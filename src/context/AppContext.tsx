import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { 
  Product, 
  HomepageProductSection,
  CartItem, 
  Order, 
  EscalationIssue, 
  StaffMember, 
  UserRole, 
  OrderStatus, 
  AvailableSeller,
  BulkEnquirySubmission,
  CustomProjectSubmission,
  CustomProjectStatus,
  AdminProjectNotification,
  Coupon,
  CouponValidationResult,
  Category,
  HomepageBanner,
  SellerBonusRecord
} from '../types';
import { CATEGORIES } from '../mockData/products';
import { INITIAL_HOMEPAGE_BANNERS } from '../mockData/banners';
import { 
  submitCustomProjectInquiry,
  CustomProjectInquiryPayload 
} from '../services/projectService';
import { 
  syncProductToFirestore, 
  deleteProductFromFirestore, 
  fetchProductsByIdsFromFirestore,
  fetchProductsPageFromFirestore,
  type ProductPage,
  type ProductPageOptions,
  syncAllProductsToFirestore,
  assignHomepageProductToFirestore,
  syncOrderToFirestore, 
  deleteOrderFromFirestore,
  subscribeToOrders,
  syncCustomProjectToFirestore,
  syncRecordToFirestore,
  fetchStaffFromFirestore,
  subscribeToStaff,
  subscribeToRecords
} from '../services/firebaseService';
import {
  subscribeToBanners,
  syncBannerToFirestore,
  deleteBannerFromFirestore,
  seedInitialBanners
} from '../services/bannerService';
import {
  subscribeToCategories,
  updateCategoryImageInFirestore,
} from '../services/categoryService';
import {
  validateAndCalculateCoupon,
  placeOrderWithCouponTransaction
} from '../services/couponService';
import {
  sendOrderPlacedEmails,
  sendSellerAssignmentEmail
} from '../services/emailService';
import {
  fetchAllSellerBonuses,
  saveSellerBonus,
  subscribeToSellerBonuses,
  formatInrBonus
} from '../services/bonusService';
import { logActivity, recordActivityLog } from '../services/auditService';
import { auth, onAuthStateChanged, testFirestoreConnection } from '../lib/firebase';
import { saveUserAppState, subscribeToUserAppState } from '../services/userStateService';
import { uploadImageDataUrl } from '../services/storageService';
import {
  trackAddToCart,
  trackCouponApplied,
  trackRemoveFromCart
} from '../services/analyticsService';

const APP_DATA_CACHE_KEYS = {
  categories: 'semix-cache-categories-v1',
  banners: 'semix-cache-banners-v1',
} as const;

const PRODUCT_WRITE_QUEUE_KEY = 'semix-product-write-queue-v1';

function readQueuedProductWrites(): Product[] {
  try {
    const cached = localStorage.getItem(PRODUCT_WRITE_QUEUE_KEY);
    if (!cached) return [];
    const parsed = JSON.parse(cached) as Product[];
    return Array.isArray(parsed) ? parsed.map(normalizeProduct) : [];
  } catch {
    return [];
  }
}

function writeQueuedProductWrites(products: Product[]): void {
  try {
    localStorage.setItem(PRODUCT_WRITE_QUEUE_KEY, JSON.stringify(products));
  } catch {
    // Ignore storage write failures.
  }
}

function readCachedData<T>(key: string, fallback: T): T {
  try {
    const cached = localStorage.getItem(key);
    return cached ? (JSON.parse(cached) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeCachedData<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Continue using live Firestore data when browser storage is unavailable.
  }
}

function clearCachedData(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore storage cleanup failures.
  }
}

export interface ToastItem {
  id: string;
  title: string;
  message?: string;
  type: 'success' | 'info' | 'warning' | 'error';
  durationMs?: number;
}

interface AppContextType {
  currentRole: UserRole;
  setCurrentRole: (role: UserRole) => void;

  // Products
  products: Product[];
  categories: Category[];
  updateCategoryImage: (categoryId: string, imageUrl: string) => Promise<void>;
  resetCategoryImage: (categoryId: string) => Promise<void>;
  updateProductStock: (productId: string, newStock: number) => Promise<void>;
  updateProduct: (product: Product) => Promise<void>;
  assignHomepageProduct: (productId: string, section: HomepageProductSection) => Promise<void>;
  addProduct: (product: Omit<Product, 'id'>) => Promise<void>;
  deleteProduct: (productId: string) => Promise<void>;
  isProductSyncing: boolean;
  isProductsLoading: boolean;
  loadAllProducts: () => Promise<void>;
  loadProductsPage: (options?: ProductPageOptions) => Promise<ProductPage>;
  loadProductsByIds: (productIds: string[]) => Promise<void>;
  syncAllProductsToFirebase: () => Promise<void>;

  // Homepage Banners
  banners: HomepageBanner[];
  addBanner: (bannerData: Omit<HomepageBanner, 'id' | 'createdAt' | 'updatedAt'>) => Promise<HomepageBanner>;
  updateBanner: (banner: HomepageBanner) => Promise<void>;
  deleteBanner: (bannerId: string) => Promise<void>;
  reorderBanners: (orderedBanners: HomepageBanner[]) => Promise<void>;
  toggleBannerActive: (bannerId: string) => Promise<void>;
  resetBannersToDefault: () => Promise<void>;

  // Cart
  cart: CartItem[];
  addToCart: (product: Product, quantity?: number) => void;
  updateCartQuantity: (productId: string, quantity: number) => void;
  removeFromCart: (productId: string) => void;
  clearCart: () => void;
  cartItemCount: number;
  cartSubtotal: number;
  calculateAppliedPrice: (product: Product, quantity: number) => number;

  // Coupon & Discounts
  appliedCoupon: Coupon | null;
  couponDiscount: number;
  applyCoupon: (code: string, userId?: string) => Promise<CouponValidationResult>;
  removeCoupon: () => void;
  placeOrderWithCoupon: (orderData: Omit<Order, 'id' | 'trackingNumber' | 'statusTimeline' | 'createdAt'>, userId?: string) => Promise<{ success: boolean; order: Order; error?: string }>;

  // Wishlist
  wishlist: string[];
  toggleWishlist: (productId: string) => void;
  isInWishlist: (productId: string) => boolean;

  // Compare
  compareList: string[];
  addToCompare: (productId: string) => boolean;
  removeFromCompare: (productId: string) => void;
  clearCompare: () => void;
  isComparing: (productId: string) => boolean;

  // Orders
  orders: Order[];
  availableSellers: AvailableSeller[];
  addAvailableSeller: (seller: AvailableSeller) => void;
  updateAvailableSeller: (id: string, updates: Partial<AvailableSeller>) => void;
  removeAvailableSeller: (id: string) => void;
  createOrder: (orderData: Omit<Order, 'id' | 'trackingNumber' | 'statusTimeline' | 'createdAt'>) => Order;
  createOfflineOrder: (
    orderData: Omit<Order, 'id' | 'trackingNumber' | 'statusTimeline' | 'createdAt' | 'userId' | 'componentListImageUrl' | 'componentListFilename'> & { createdAt?: string },
    componentListDataUrl: string,
    attachmentFilename: string,
    existingAttachmentUrl?: string
  ) => Promise<Order>;
  collectOfflineOrderPayment: (orderId: string, amount: number, deliverAfterPayment?: boolean) => Promise<void>;
  deleteOrder: (orderId: string) => Promise<void>;
  assignSellerToOrder: (orderId: string, sellerId: string, sellerName: string, notes?: string) => Promise<void>;
  updateOrderStatus: (orderId: string, newStatus: OrderStatus, note?: string, updatedBy?: string, courierInfo?: { courier?: string; courierTrackingId?: string; packedBy?: string }) => void;
  adminOverrideOrder: (orderId: string, updates: Partial<Order>) => void;
  flagMissingOrderItems: (orderId: string, missingItems: Array<{ productId: string; sku: string; name: string; quantity: number; reason?: string }>, note?: string) => void;

  // Escalations
  escalations: EscalationIssue[];
  reportEscalation: (issue: Omit<EscalationIssue, 'id' | 'createdAt' | 'status'>) => void;
  resolveEscalation: (id: string, resolutionNote: string, resolvedBy: string) => void;

  // Seller Bonuses
  sellerBonuses: Record<string, SellerBonusRecord>;
  updateSellerBonus: (sellerId: string, amount: number, sellerName?: string, sellerEmail?: string) => Promise<{ success: boolean; error?: string }>;
  getSellerBonus: (sellerId: string) => number;

  // Staff
  staff: StaffMember[];
  addStaff: (member: Omit<StaffMember, 'id' | 'lastActive'>) => void;
  toggleStaffStatus: (id: string) => void;

  // Bulk Enquiries
  bulkEnquiries: BulkEnquirySubmission[];
  submitBulkEnquiry: (enquiry: Omit<BulkEnquirySubmission, 'id' | 'createdAt' | 'status'>) => BulkEnquirySubmission;

  // Custom Project Development
  customProjects: CustomProjectSubmission[];
  submitCustomProject: (payload: CustomProjectInquiryPayload) => Promise<CustomProjectSubmission>;
  updateCustomProjectStatus: (id: string, status: CustomProjectStatus, adminNotes?: string) => void;
  addCustomProjectReply: (id: string, message: string, quoteAmount?: string) => void;
  adminNotifications: AdminProjectNotification[];
  markAdminNotificationRead: (id: string) => void;

  // Global Search
  searchQuery: string;
  setSearchQuery: (query: string) => void;

  // Toast
  toasts: ToastItem[];
  showToast: (title: string, message?: string, type?: ToastItem['type'], durationMs?: number) => void;
  removeToast: (id: string) => void;

  resetDemoData: () => void;
  isFirebaseLive: boolean;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

function mergeCategoriesWithDefaults(remoteCategories: Category[]): Category[] {
  const remoteById = new Map(remoteCategories.map((category) => [category.id, category]));
  const defaultIds = new Set(CATEGORIES.map((category) => category.id));

  return [
    ...CATEGORIES.map((defaultCategory) => ({
      ...defaultCategory,
      ...remoteById.get(defaultCategory.id),
      name: defaultCategory.name,
      slug: defaultCategory.slug,
    })),
    ...remoteCategories.filter((category) => !defaultIds.has(category.id)),
  ];
}

const STORAGE_KEYS = {
  ROLE: 'rietz_user_role',
  PRODUCTS: 'rietz_products_v1',
  CART: 'rietz_cart_v1',
  WISHLIST: 'rietz_wishlist_v1',
  COMPARE: 'rietz_compare_v1',
  ORDERS: 'rietz_orders_v1',
  SELLERS: 'rietz_available_sellers_v3',
  ESCALATIONS: 'rietz_escalations_v1',
  STAFF: 'rietz_staff_v2',
  BULK_ENQUIRIES: 'rietz_bulk_enquiries_v1',
  CUSTOM_PROJECTS: 'rietz_custom_projects_v1',
  ADMIN_NOTIFICATIONS: 'rietz_admin_notifications_v1',
};

export const normalizeProduct = (p: Partial<Product> & Record<string, any>): Product => {
  let imagesList: string[] = [];
  if (Array.isArray(p.images) && p.images.length > 0) {
    imagesList = p.images.filter((img: any) => typeof img === 'string' && img.trim().length > 0);
  }
  if (imagesList.length === 0 && typeof p.image === 'string' && p.image.trim().length > 0) {
    imagesList = [p.image.trim()];
  }
  return {
    ...(p as Product),
    image: imagesList[0] || '',
    images: imagesList,
  };
};

export const normalizeOrder = (o: Partial<Order> & Record<string, any>): Order => {
  const isAssigned = Boolean(o.assignedSellerId);
  const rawStatus = (o.status || 'pending_assignment') as OrderStatus;
  const computedStatus: OrderStatus = isAssigned && rawStatus === 'pending_assignment'
    ? 'assigned'
    : rawStatus;

  const status: OrderStatus = !isAssigned && (computedStatus === 'placed' || !computedStatus)
    ? 'pending_assignment'
    : computedStatus;
  const amountPaid = o.amountPaid ?? (o.paymentStatus === 'Paid' ? o.totalAmount || 0 : 0);

  return {
    id: o.id || `ORD-${Math.floor(10000 + Math.random() * 90000)}`,
    trackingNumber: o.trackingNumber || `RTZ-IN-${Math.floor(10000 + Math.random() * 90000)}`,
    customer: o.customer || {
      fullName: 'Customer',
      phone: '+91 99999 88888',
      email: 'customer@example.com',
      street: 'Makers Street',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411001'
    },
    items: o.items || [],
    subtotal: o.subtotal || 0,
    shippingFee: o.shippingFee || 0,
    tax: o.tax || 0,
    discount: o.discount || 0,
    totalAmount: o.totalAmount || 0,
    status,
    statusTimeline: o.statusTimeline || [],
    createdAt: o.createdAt || new Date().toISOString(),
    paymentMethod: o.paymentMethod || 'UPI',
    paymentStatus: o.paymentStatus || 'Paid',
    amountPaid,
    balanceDue: o.balanceDue ?? Math.max(0, (o.totalAmount || 0) - amountPaid),
    paymentTransactions: Array.isArray(o.paymentTransactions) ? o.paymentTransactions : undefined,
    isOfflineOrder: Boolean(o.isOfflineOrder),
    componentListImageUrl: o.componentListImageUrl,
    componentListFilename: o.componentListFilename,
    packingNotes: o.packingNotes,
    courier: o.courier,
    courierTrackingId: o.courierTrackingId,
    packedBy: o.packedBy,
    assignedSellerId: o.assignedSellerId ?? null,
    assignedSellerName: o.assignedSellerName ?? null,
    assignedAt: o.assignedAt ?? null,
  };
};

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isFirebaseLive, setIsFirebaseLive] = useState(true);

  const isAdminOrSellerOrTeam = () => {
    const email = auth.currentUser?.email?.trim().toLowerCase() || '';
    return email.includes('admin@') || email.includes('seller@') || email.includes('team@');
  };

  const isAdminOnly = () => {
    const email = auth.currentUser?.email?.trim().toLowerCase() || '';
    return email.includes('admin@');
  };

  useEffect(() => {
    const scheduleConnectionCheck = window.setTimeout(() => {
      testFirestoreConnection()
        .then(() => setIsFirebaseLive(true))
        .catch(() => setIsFirebaseLive(false));
    }, 2000);

    return () => window.clearTimeout(scheduleConnectionCheck);
  }, []);

  const [currentRole, setCurrentRoleState] = useState<UserRole>('customer');

  const setCurrentRole = (role: UserRole) => {
    setCurrentRoleState(role);
  };

  const [products, setProducts] = useState<Product[]>([]);
  const [isProductsLoading, setIsProductsLoading] = useState(true);

  const productsRef = useRef(products);
  const fullCatalogLoaderRef = useRef<(() => Promise<void>) | null>(null);

  const loadAllProducts = React.useCallback(() => new Promise<void>((resolve, reject) => {
    window.setTimeout(() => {
      const loadCatalog = fullCatalogLoaderRef.current;
      if (!loadCatalog) {
        reject(new Error('The full product catalog loader is not ready.'));
        return;
      }
      loadCatalog().then(resolve, reject);
    }, 0);
  }), []);
  const loadProductsByIds = React.useCallback(async (productIds: string[]) => {
    const missingIds = productIds.filter((id) => !productsRef.current.some((product) => product.id === id));
    if (missingIds.length === 0) return;

    const fetchedProducts = await fetchProductsByIdsFromFirestore(missingIds);
    const productsById = new Map(productsRef.current.map((product) => [product.id, product]));
    fetchedProducts.forEach((product) => productsById.set(product.id, normalizeProduct(product)));
    const nextProducts = Array.from(productsById.values());
    productsRef.current = nextProducts;
    setProducts(nextProducts);
  }, []);
  const loadProductsPage = React.useCallback(async (options?: ProductPageOptions) => {
    const page = await fetchProductsPageFromFirestore(options);
    const productsById = new Map(productsRef.current.map((product) => [product.id, product]));
    page.products.forEach((product) => productsById.set(product.id, normalizeProduct(product)));
    const nextProducts = Array.from(productsById.values())
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    productsRef.current = nextProducts;
    setProducts(nextProducts);
    return page;
  }, []);

  useEffect(() => {
    productsRef.current = products;
  }, [products]);

  const [isProductSyncing, setIsProductSyncing] = useState(false);

  // The storefront keeps a small live window; operational screens explicitly request the full catalog.
  useEffect(() => {
    let isMounted = true;
    let fullCatalogPromise: Promise<void> | undefined;
    let fullCatalogLoaded = false;

    const startFullCatalogSync = (): Promise<void> => {
      if (fullCatalogLoaded) return Promise.resolve();
      if (fullCatalogPromise) return fullCatalogPromise;

      fullCatalogPromise = (async () => {
        let cursor: ProductPageOptions['after'] = null;
        let hasMore = true;
        let pageNumber = 0;
        const catalogById = new Map<string, Product>();

        while (hasMore) {
          const page = await fetchProductsPageFromFirestore({
            after: cursor,
            pageSize: 500,
            sortBy: 'newest',
          });

          page.products.forEach((product) => {
            catalogById.set(product.id, normalizeProduct(product));
          });
          cursor = page.nextCursor;
          hasMore = page.hasMore;
          pageNumber += 1;

          if (!isMounted) return;
          if (pageNumber === 1 || !hasMore) {
            const mergedProducts = new Map(catalogById);
            productsRef.current.forEach((product) => mergedProducts.set(product.id, product));
            readQueuedProductWrites().forEach((product) => mergedProducts.set(product.id, product));
            const nextProducts = Array.from(mergedProducts.values())
              .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
            productsRef.current = nextProducts;
            setProducts(nextProducts);
            setIsProductsLoading(false);

            const loadedIds = new Set(catalogById.keys());
            writeQueuedProductWrites(
              readQueuedProductWrites().filter((product) => !loadedIds.has(product.id))
            );
          }

          if (hasMore) {
            await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
          }
        }

        fullCatalogLoaded = true;
      })().catch((error: unknown) => {
        console.warn('[Firestore] Full catalog page load notice:', error instanceof Error ? error.message : error);
        setIsProductsLoading(false);
        fullCatalogPromise = undefined;
        throw error;
      });

      return fullCatalogPromise;
    };

    fullCatalogLoaderRef.current = startFullCatalogSync;
    setIsProductsLoading(false);

    return () => {
      isMounted = false;
      fullCatalogLoaderRef.current = null;
    };
  }, []);

  // Cart
  const [cart, setCart] = useState<CartItem[]>([]);
  const [userStateReady, setUserStateReady] = useState(false);

  // Wishlist
  const [wishlist, setWishlist] = useState<string[]>([]);

  // Compare List
  const [compareList, setCompareList] = useState<string[]>([]);

  useEffect(() => {
    let unsubscribeState: (() => void) | undefined;
    const unsubscribeAuth = onAuthStateChanged(auth, (firebaseUser) => {
      unsubscribeState?.();
      setCart([]);
      setWishlist([]);
      setCompareList([]);
      setUserStateReady(!firebaseUser);
      if (!firebaseUser) return;
      unsubscribeState = subscribeToUserAppState(firebaseUser.uid, (state) => {
        setCart(state.cart || []);
        setWishlist(state.wishlist || []);
        setCompareList(state.compareList || []);
        setUserStateReady(true);
      });
    });
    return () => {
      unsubscribeState?.();
      unsubscribeAuth();
    };
  }, []);

  useEffect(() => {
    const userId = auth.currentUser?.uid;
    if (userId && userStateReady) void saveUserAppState(userId, { cart, wishlist, compareList }).catch((error) => {
      console.error('[UserState] Could not save customer state:', error);
    });
  }, [cart, wishlist, compareList, userStateReady]);

  // Categories
  const [categories, setCategories] = useState<Category[]>(() =>
    readCachedData<Category[]>(APP_DATA_CACHE_KEYS.categories, CATEGORIES)
  );

  useEffect(() => {
    let isMounted = true;
    const unsub = subscribeToCategories((data) => {
      if (isMounted) {
        const mergedCategories = data.length > 0 ? mergeCategoriesWithDefaults(data) : [];
        setCategories(mergedCategories);
        writeCachedData(APP_DATA_CACHE_KEYS.categories, mergedCategories);
      }
    }, (err) => console.warn('[CategoryService] Listener error:', err));

    return () => {
      isMounted = false;
      unsub();
    };
  }, []);

  const updateCategoryImage = async (categoryId: string, imageUrl: string) => {
    await updateCategoryImageInFirestore(categoryId, imageUrl);
    setCategories((prev) => prev.map((c) => (c.id === categoryId ? { ...c, image: imageUrl } : c)));
    showToast('Category Image Updated', 'New category image saved and live across store', 'success');
  };

  const resetCategoryImage = async (categoryId: string) => {
    const defaultCat = CATEGORIES.find((c) => c.id === categoryId);
    const defaultImg = defaultCat?.image || '';
    if (defaultImg) {
      await updateCategoryImage(categoryId, defaultImg);
    }
  };

  // Homepage Banners
  const [banners, setBanners] = useState<HomepageBanner[]>(() =>
    readCachedData<HomepageBanner[]>(APP_DATA_CACHE_KEYS.banners, INITIAL_HOMEPAGE_BANNERS)
  );

  useEffect(() => {
    let isMounted = true;
    const unsub = subscribeToBanners((data) => {
      if (isMounted) {
        const nextBanners = data || [];
        setBanners(nextBanners);
        writeCachedData(APP_DATA_CACHE_KEYS.banners, nextBanners);
      }
    }, (err) => console.warn('[BannerService] Listener error:', err));

    return () => {
      isMounted = false;
      unsub();
    };
  }, []);

  const addBanner = async (bannerData: Omit<HomepageBanner, 'id' | 'createdAt' | 'updatedAt'>): Promise<HomepageBanner> => {
    const newBanner: HomepageBanner = {
      ...bannerData,
      id: `banner-${Date.now()}`,
      order: banners.length + 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await syncBannerToFirestore(newBanner);
    const nextBanners = [...banners, newBanner].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    setBanners(nextBanners);
    writeCachedData(APP_DATA_CACHE_KEYS.banners, nextBanners);
    showToast('Banner Added', `Added banner "${newBanner.title}" to homepage`, 'success');

    return newBanner;
  };

  const updateBanner = async (updatedBanner: HomepageBanner) => {
    const withTimestamp = {
      ...updatedBanner,
      updatedAt: new Date().toISOString(),
    };

    await syncBannerToFirestore(withTimestamp);
    const nextBanners = banners.map((b) => (b.id === updatedBanner.id ? withTimestamp : b));
    setBanners(nextBanners);
    writeCachedData(APP_DATA_CACHE_KEYS.banners, nextBanners);
    showToast('Banner Updated', `Updated banner "${updatedBanner.title}"`, 'success');
  };

  const deleteBanner = async (bannerId: string) => {
    await deleteBannerFromFirestore(bannerId);
    const nextBanners = banners.filter((b) => b.id !== bannerId);
    setBanners(nextBanners);
    writeCachedData(APP_DATA_CACHE_KEYS.banners, nextBanners);
    showToast('Banner Deleted', 'Banner removed from homepage slides', 'info');
  };

  const reorderBanners = async (orderedBanners: HomepageBanner[]) => {
    const updatedWithOrder = orderedBanners.map((banner, index) => ({
      ...banner,
      order: index + 1,
      updatedAt: new Date().toISOString(),
    }));

    await Promise.all(updatedWithOrder.map((b) => syncBannerToFirestore(b)));
    setBanners(updatedWithOrder);
    showToast('Banners Reordered', 'New slide sequence saved', 'success');
  };

  const toggleBannerActive = async (bannerId: string) => {
    const target = banners.find((b) => b.id === bannerId);
    if (!target) return;
    const updated = { ...target, isActive: !target.isActive, updatedAt: new Date().toISOString() };
    await updateBanner(updated);
  };

  const resetBannersToDefault = async () => {
    await seedInitialBanners();
    showToast('Banners Reset', 'Restored default homepage hero slides', 'info');
  };

  // Orders
  const [orders, setOrders] = useState<Order[]>([]);
  const [availableSellers, setAvailableSellers] = useState<AvailableSeller[]>([]);

  useEffect(() => {
    clearCachedData(STORAGE_KEYS.ORDERS);
    clearCachedData(STORAGE_KEYS.SELLERS);
  }, []);

  const addAvailableSeller = (seller: AvailableSeller) => {
    setAvailableSellers((prev) => {
      const exists = prev.some((s) => s.id === seller.id || s.email.toLowerCase() === seller.email.toLowerCase());
      if (exists) {
        return prev.map((s) => (s.id === seller.id || s.email.toLowerCase() === seller.email.toLowerCase() ? { ...s, ...seller } : s));
      }
      return [...prev, seller];
    });
  };

  const updateAvailableSeller = (id: string, updates: Partial<AvailableSeller>) => {
    setAvailableSellers((prev) => prev.map((s) => (s.id === id ? { ...s, ...updates } : s)));
  };

  const removeAvailableSeller = (id: string) => {
    setAvailableSellers((prev) => prev.filter((s) => s.id !== id));
  };

  // Seller Bonuses
  const [sellerBonuses, setSellerBonuses] = useState<Record<string, SellerBonusRecord>>({});

  useEffect(() => {
    let isMounted = true;
    let unsubscribeBonuses: (() => void) | undefined;
    const applyBonuses = (map: Record<string, SellerBonusRecord>) => {
      setSellerBonuses(map);
      setAvailableSellers((prev) =>
        prev.map((s) => ({
          ...s,
          bonusAmount: map[s.id]?.bonusAmount || 0,
          bonusUpdatedAt: map[s.id]?.updatedAt,
          bonusUpdatedBy: map[s.id]?.updatedBy,
        }))
      );
    };

    const unsubscribeAuth = onAuthStateChanged(auth, (firebaseUser) => {
      unsubscribeBonuses?.();
      unsubscribeBonuses = undefined;
      if (!firebaseUser || !isAdminOrSellerOrTeam()) return;

      fetchAllSellerBonuses()
        .then((remoteBonuses) => {
          if (!isMounted) return;
          const map: Record<string, SellerBonusRecord> = {};
          (remoteBonuses || []).forEach((b) => {
            map[b.sellerId] = b;
          });
          applyBonuses(map);
        })
        .catch((err) => console.warn('[Bonuses] Initial fetch error:', err));

      unsubscribeBonuses = subscribeToSellerBonuses((updatedMap) => {
        if (!isMounted) return;
        setSellerBonuses(updatedMap);
        applyBonuses(updatedMap);
      });
    });

    return () => {
      isMounted = false;
      unsubscribeBonuses?.();
      unsubscribeAuth();
    };
  }, []);

  const updateSellerBonus = async (
    sellerId: string,
    amount: number,
    sellerName?: string,
    sellerEmail?: string
  ): Promise<{ success: boolean; error?: string }> => {
    const result = await saveSellerBonus(sellerId, amount, sellerName, sellerEmail);
    if (result.success && result.data) {
      const rec = result.data;
      setSellerBonuses((prev) => ({ ...prev, [sellerId]: rec }));
      setAvailableSellers((prev) =>
        prev.map((s) =>
          s.id === sellerId
            ? { ...s, bonusAmount: amount, bonusUpdatedAt: rec.updatedAt, bonusUpdatedBy: rec.updatedBy }
            : s
        )
      );
      showToast('Bonus Updated Successfully', `Assigned ${formatInrBonus(amount)} to ${sellerName || 'seller'}`, 'success');
      
      recordActivityLog({
        userId: 'usr-admin-01',
        userEmail: 'aryangandhale27@gmail.com',
        userName: 'Admin Controller',
        userRole: 'admin',
        actionType: 'BONUS_ALLOCATION',
        targetEntity: 'seller_bonuses',
        targetId: sellerId,
        changes: {
          diffs: {
            bonusAmount: { oldValue: rec.previousBonus, newValue: amount },
          },
          affectedFields: ['bonusAmount'],
          summary: `Admin set bonus for ${sellerName || sellerId} to ${formatInrBonus(amount)}`,
        },
        metadata: {
          source: 'web_client',
          route: '/admin',
        },
      }).catch((e) => console.warn('[AuditService] bonus log deferred:', e));

      return { success: true };
    } else {
      const errorMsg = result.error || 'Please enter a valid bonus amount.';
      showToast('Bonus Update Failed', errorMsg, 'error');
      return { success: false, error: errorMsg };
    }
  };

  const getSellerBonus = (sellerId: string): number => {
    if (sellerBonuses[sellerId] && typeof sellerBonuses[sellerId].bonusAmount === 'number') {
      return sellerBonuses[sellerId].bonusAmount;
    }
    const found = availableSellers.find((s) => s.id === sellerId);
    return found?.bonusAmount || 0;
  };

  // Orders live sync
  useEffect(() => {
    let isMounted = true;
    let unsubscribeOrders: (() => void) | undefined;
    const unsubscribeAuth = onAuthStateChanged(auth, (firebaseUser) => {
      unsubscribeOrders?.();
      unsubscribeOrders = undefined;

      if (!firebaseUser) {
        setOrders([]);
        return;
      }

      unsubscribeOrders = subscribeToOrders((remoteOrders) => {
        if (!isMounted) return;
        const ordersById = new Map<string, Order>();
        (remoteOrders || []).forEach((remoteOrder) => {
          const normalizedOrder = normalizeOrder(remoteOrder);
          ordersById.set(normalizedOrder.id, normalizedOrder);
        });
        const nextOrders = Array.from(ordersById.values());
        setOrders(nextOrders);
      }, (err) => {
        console.warn('[Firestore] Orders live listener notice:', err?.message || err);
      });
    });

    return () => {
      isMounted = false;
      unsubscribeOrders?.();
      unsubscribeAuth();
    };
  }, []);

  const [escalations, setEscalations] = useState<EscalationIssue[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);

  useEffect(() => {
    let isMounted = true;
    if (!isAdminOnly()) {
      setStaff([]);
      return;
    }

    fetchStaffFromFirestore()
      .then((remoteStaff) => {
        if (isMounted) setStaff(remoteStaff);
      })
      .catch((err) => console.warn('[Firestore] Staff load notice:', err?.message || err));

    const unsubscribe = subscribeToStaff((remoteStaff) => {
      if (isMounted) setStaff(remoteStaff);
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, []);

  const [bulkEnquiries, setBulkEnquiries] = useState<BulkEnquirySubmission[]>([]);

  useEffect(() => {
    if (!isAdminOnly()) {
      setBulkEnquiries([]);
      return;
    }

    const unsubscribe = subscribeToRecords(
      'bulk_enquiries',
      (records) => setBulkEnquiries(records as BulkEnquirySubmission[]),
      (err) => console.warn('[Firestore] Bulk enquiry listener notice:', err?.message || err)
    );
    return () => unsubscribe();
  }, []);

  const submitBulkEnquiry = (enquiryData: Omit<BulkEnquirySubmission, 'id' | 'createdAt' | 'status'>): BulkEnquirySubmission => {
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const newId = `ENQ-2026-${randomSuffix}`;
    const newEnquiry: BulkEnquirySubmission = {
      ...enquiryData,
      id: newId,
      status: 'submitted',
      createdAt: new Date().toISOString().split('T')[0],
      userId: auth.currentUser?.uid || '',
    };
    setBulkEnquiries((prev) => [newEnquiry, ...prev]);
    void syncRecordToFirestore('bulk_enquiries', newId, newEnquiry as unknown as Record<string, unknown>);
    showToast('Bulk Enquiry Submitted!', `Quotation ticket #${newId} logged for priority evaluation.`, 'success');
    return newEnquiry;
  };

  const [customProjects, setCustomProjects] = useState<CustomProjectSubmission[]>([]);

  useEffect(() => {
    if (!isAdminOnly()) {
      setCustomProjects([]);
      return;
    }

    const unsubscribe = subscribeToRecords(
      'customProjects',
      (records) => setCustomProjects(records as CustomProjectSubmission[]),
      (err) => console.warn('[Firestore] Custom project listener notice:', err?.message || err)
    );
    return () => unsubscribe();
  }, []);

  const [adminNotifications, setAdminNotifications] = useState<AdminProjectNotification[]>([]);

  const submitCustomProject = async (payload: CustomProjectInquiryPayload): Promise<CustomProjectSubmission> => {
    const newSubmission = await submitCustomProjectInquiry({
      ...payload,
      userId: auth.currentUser?.uid || undefined,
    } as CustomProjectInquiryPayload & { userId?: string });
    const ownedSubmission = {
      ...newSubmission,
      userId: auth.currentUser?.uid || undefined,
    } as CustomProjectSubmission;
    setCustomProjects((prev) => [ownedSubmission, ...prev]);

    const notifId = 'notif-' + Date.now();
    const newNotification: AdminProjectNotification = {
      id: notifId,
      projectId: ownedSubmission.id,
      projectTitle: ownedSubmission.projectName,
      clientName: ownedSubmission.clientName,
      timestamp: ownedSubmission.createdAt,
      read: false,
      message: `New custom engineering project "${newSubmission.projectName}" (${newSubmission.category}) submitted by ${newSubmission.clientName} (${newSubmission.companyName}).`
    };
    setAdminNotifications((prev) => [newNotification, ...prev]);

    await syncCustomProjectToFirestore(ownedSubmission);
    showToast('Project Submitted to Admin', `Custom Project Ticket #${newSubmission.id} registered for technical review.`, 'success');
    return ownedSubmission;
  };

  const updateCustomProjectStatus = (id: string, status: CustomProjectStatus, adminNotes?: string) => {
    const now = new Date();
    const dateStr = `${now.toISOString().split('T')[0]} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    const project = customProjects.find((item) => item.id === id);
    setCustomProjects((prev) =>
      prev.map((proj) =>
        proj.id === id
          ? {
              ...proj,
              status,
              updatedAt: dateStr,
              ...(adminNotes !== undefined ? { adminNotes } : {})
            }
          : proj
      )
    );
    if (project) void syncRecordToFirestore('customProjects', id, { ...project, status, updatedAt: dateStr, ...(adminNotes !== undefined ? { adminNotes } : {}) });
    showToast('Project Status Updated', `Ticket #${id} status changed to ${status}`, 'info');
  };

  const addCustomProjectReply = (id: string, message: string, quoteAmount?: string) => {
    const now = new Date();
    const dateStr = `${now.toISOString().split('T')[0]} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    const replyItem = {
      id: 'rep-' + Date.now(),
      sender: 'admin' as const,
      senderName: 'SEMIX LABS Engineering Admin',
      message,
      quotedAmount: quoteAmount,
      timestamp: dateStr
    };

    const project = customProjects.find((item) => item.id === id);
    setCustomProjects((prev) =>
      prev.map((proj) =>
        proj.id === id
          ? {
              ...proj,
              status: quoteAmount ? 'Quoted' : 'In Discussion',
              quoteAmount: quoteAmount || proj.quoteAmount,
              updatedAt: dateStr,
              replies: [...(proj.replies || []), replyItem]
            }
          : proj
      )
    );
    if (project) void syncRecordToFirestore('customProjects', id, { ...project, replies: [...(project.replies || []), replyItem], status: quoteAmount ? 'Quoted' : 'In Discussion', quoteAmount: quoteAmount || project.quoteAmount, updatedAt: dateStr });
    showToast('Quote / Communication Sent', `Quotation dispatched to client for #${id}`, 'success');
  };

  const markAdminNotificationRead = (id: string) => {
    setAdminNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true } : n))
    );
  };

  const [searchQuery, setSearchQuery] = useState('');
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const showToast = React.useCallback((title: string, message?: string, type: ToastItem['type'] = 'success', durationMs = 1300) => {
    const id = Date.now().toString() + Math.random().toString(36).substring(2, 5);
    const visibleDuration = Math.min(durationMs, 1300);
    setToasts((prev) => [...prev, { id, title, message, type, durationMs: visibleDuration }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, visibleDuration);
  }, []);

  const removeToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  const calculateAppliedPrice = (product: Product, quantity: number): number => {
    if (!product.bulkTiers || product.bulkTiers.length === 0) {
      return product.price;
    }
    const sorted = [...product.bulkTiers].sort((a, b) => b.minQty - a.minQty);
    for (const tier of sorted) {
      if (quantity >= tier.minQty) {
        return tier.unitPrice;
      }
    }
    return product.price;
  };

  const addToCart = (product: Product, quantity = 1) => {
    const existingItem = cart.find((item) => item.product.id === product.id);
    const nextQuantity = (existingItem?.quantity || 0) + quantity;
    trackAddToCart(product, quantity, calculateAppliedPrice(product, nextQuantity));

    setCart((prev) => {
      const existing = prev.find((item) => item.product.id === product.id);
      if (existing) {
        const newQty = existing.quantity + quantity;
        const appliedUnitPrice = calculateAppliedPrice(product, newQty);
        return prev.map((item) =>
          item.product.id === product.id
            ? { ...item, quantity: newQty, appliedUnitPrice }
            : item
        );
      } else {
        const appliedUnitPrice = calculateAppliedPrice(product, quantity);
        return [...prev, { product, quantity, appliedUnitPrice }];
      }
    });
    showToast('Added to Cart', `${quantity} × ${product.name}`, 'success');
  };

  const updateCartQuantity = (productId: string, quantity: number) => {
    if (quantity <= 0) {
      removeFromCart(productId);
      return;
    }
    setCart((prev) =>
      prev.map((item) => {
        if (item.product.id === productId) {
          const appliedUnitPrice = calculateAppliedPrice(item.product, quantity);
          return { ...item, quantity, appliedUnitPrice };
        }
        return item;
      })
    );
  };

  const removeFromCart = (productId: string) => {
    const itemToRemove = cart.find((item) => item.product.id === productId);
    if (itemToRemove) trackRemoveFromCart(itemToRemove);
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
    showToast('Item Removed', 'Product removed from your cart', 'info');
  };

  const clearCart = () => {
    setCart([]);
    setAppliedCoupon(null);
    setCouponDiscount(0);
  };

  const cartItemCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const cartSubtotal = cart.reduce((sum, item) => sum + item.appliedUnitPrice * item.quantity, 0);

  const [appliedCoupon, setAppliedCoupon] = useState<Coupon | null>(null);
  const [couponDiscount, setCouponDiscount] = useState<number>(0);

  useEffect(() => {
    if (appliedCoupon) {
      if (cartSubtotal < appliedCoupon.minOrderValue) {
        setCouponDiscount(0);
      } else {
        let raw = 0;
        if (appliedCoupon.discountType === 'percentage') {
          raw = (cartSubtotal * appliedCoupon.discountValue) / 100;
          if (appliedCoupon.maxDiscount && appliedCoupon.maxDiscount > 0) {
            raw = Math.min(raw, appliedCoupon.maxDiscount);
          }
        } else {
          raw = appliedCoupon.discountValue;
        }
        setCouponDiscount(Math.min(cartSubtotal, Math.max(0, raw)));
      }
    } else {
      setCouponDiscount(0);
    }
  }, [cartSubtotal, appliedCoupon]);

  const applyCoupon = async (code: string, userId?: string): Promise<CouponValidationResult> => {
    const res = await validateAndCalculateCoupon(code, cartSubtotal, userId || 'guest_user');
    if (res.isValid && res.coupon) {
      setAppliedCoupon(res.coupon);
      setCouponDiscount(res.discount);
      trackCouponApplied(res.coupon.code, res.discount, cartSubtotal);
      showToast(
        'Coupon Applied!',
        `Voucher ${res.coupon.code} applied. Saved ₹${Math.round(res.discount).toLocaleString('en-IN')}`,
        'success'
      );
    } else {
      showToast('Coupon Not Applied', res.error || 'Invalid coupon code.', 'error');
    }
    return res;
  };

  const removeCoupon = () => {
    setAppliedCoupon(null);
    setCouponDiscount(0);
    showToast('Coupon Removed', 'Standard item pricing restored.', 'info');
  };

  const toggleWishlist = (productId: string) => {
    const prod = products.find((p) => p.id === productId);
    setWishlist((prev) => {
      if (prev.includes(productId)) {
        showToast('Removed from Wishlist', prod ? prod.name : '', 'info');
        return prev.filter((id) => id !== productId);
      } else {
        showToast('Saved to Wishlist', prod ? prod.name : '', 'success');
        return [...prev, productId];
      }
    });
  };

  const isInWishlist = (productId: string) => wishlist.includes(productId);

  const addToCompare = (productId: string): boolean => {
    if (compareList.includes(productId)) {
      removeFromCompare(productId);
      return false;
    }
    if (compareList.length >= 4) {
      showToast('Compare Limit Reached', 'You can compare up to 4 components at once', 'warning');
      return false;
    }
    setCompareList((prev) => [...prev, productId]);
    const prod = products.find((p) => p.id === productId);
    showToast('Added to Comparison', prod ? prod.name : '', 'info');
    return true;
  };

  const removeFromCompare = (productId: string) => {
    setCompareList((prev) => prev.filter((id) => id !== productId));
  };

  const clearCompare = () => {
    setCompareList([]);
  };

  const isComparing = (productId: string) => compareList.includes(productId);

  const updateProductStock = async (productId: string, newStock: number) => {
    const current = products.find((p) => p.id === productId);
    if (!current) throw new Error('Product not found');
    const updated = { ...current, stockCount: Math.max(0, newStock), inStock: newStock > 0 };
    await syncProductToFirestore(updated);
    setProducts((prev) => prev.map((p) => (p.id === productId ? updated : p)));
    showToast('Inventory Updated', `Stock count updated to ${newStock} units`, 'success');
  };

  const updateProduct = async (updated: Product) => {
    const nowIso = new Date().toISOString();
    const normalized = normalizeProduct({
      ...updated,
      updatedAt: nowIso,
    });
    await syncProductToFirestore(normalized);
    setProducts((prev) => prev.map((p) => (p.id === normalized.id ? normalized : p)));
    showToast('Product Updated', `${normalized.name} changes synced to Firebase`, 'success');
  };

  const assignHomepageProduct = async (productId: string, section: HomepageProductSection) => {
    const product = products.find((item) => item.id === productId);
    if (!product) {
      showToast('Product Not Found', 'Reload the catalog and try again.', 'error');
      return;
    }

    try {
      const updates = await assignHomepageProductToFirestore(product, section);
      setProducts((current) => current.map((item) => {
        const update = updates.find((entry) => entry.id === item.id);
        return update ? { ...item, ...update.changes } : item;
      }));
      showToast(
        section === 'trending' ? 'Added to Trending' : 'Added to Fresh Silicon',
        `${product.name} is now featured on the homepage.`,
        'success'
      );
    } catch (error) {
      console.error('[App] Homepage section assignment failed:', error);
      showToast('Assignment Failed', 'Could not update the homepage section in Firestore.', 'error');
    }
  };

  const addProduct = async (productData: Omit<Product, 'id'>) => {
    const id = productData.sku 
      ? `prod-${productData.sku.toLowerCase().replace(/[^a-z0-9]/g, '-')}` 
      : `prod-${Date.now().toString().slice(-6)}`;

    const nowIso = new Date().toISOString();
    const authUserName = auth.currentUser?.displayName || auth.currentUser?.email?.split('@')[0]?.replace(/[._]/g, ' ') || 'Team Member';
    const authUserEmail = auth.currentUser?.email || '';

    const normalized = normalizeProduct({ 
      ...productData, 
      id,
      createdAt: nowIso,
      updatedAt: nowIso,
      addedBy: authUserName,
      addedByEmail: authUserEmail,
      addedByRole: currentRole || 'team',
    });

    const nextProducts = [normalized, ...products.filter((p) => p.id !== id)];
    setProducts(nextProducts);

    try {
      await syncProductToFirestore(normalized);
      showToast('Product Stored in Firebase', `${normalized.name} successfully published to catalog & Firestore`, 'success');
    } catch (error) {
      console.warn('[AppContext] Product sync failed:', error);
      const queuedProducts = [normalized, ...readQueuedProductWrites().filter((qp) => qp.id !== normalized.id)];
      writeQueuedProductWrites(queuedProducts);
      showToast('Product Saved Locally', `${normalized.name} preserved locally until sync resumes.`, 'warning');
    }
  };

  const syncAllProductsToFirebase = async () => {
    setIsProductSyncing(true);
    try {
      const result = await syncAllProductsToFirestore(products);
      showToast('Firebase Catalog Sync', `Synced ${result.count} products to Cloud Firestore`, 'success');
    } catch (err: any) {
      showToast('Sync Error', err?.message || 'Could not sync all products to Firebase', 'warning');
    } finally {
      setIsProductSyncing(false);
    }
  };

  const deleteProduct = async (productId: string) => {
    await deleteProductFromFirestore(productId);
    const nextProducts = products.filter((p) => p.id !== productId);
    setProducts(nextProducts);
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
    setWishlist((prev) => prev.filter((id) => id !== productId));
    setCompareList((prev) => prev.filter((id) => id !== productId));
    showToast('Product Removed', 'Component permanently deleted from catalog', 'warning');
  };

  const createOrder = (orderData: Omit<Order, 'id' | 'trackingNumber' | 'statusTimeline' | 'createdAt'>): Order => {
    const orderNum = Math.floor(10000 + Math.random() * 90000);
    const id = `ORD-${orderNum}`;
    const trackingNumber = `RTZ-IN-${orderNum}${Math.floor(10 + Math.random() * 90)}`;
    const now = new Date();
    const formattedDate = `${now.toISOString().split('T')[0]} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;

    const initialStatus: OrderStatus = orderData.status || 'pending_assignment';

    const newOrder: Order = {
      ...orderData,
      id,
      trackingNumber,
      status: initialStatus,
      assignedSellerId: orderData.assignedSellerId ?? null,
      assignedSellerName: orderData.assignedSellerName ?? null,
      assignedAt: orderData.assignedAt ?? null,
      userId: auth.currentUser?.uid || orderData.customer.email,
      createdAt: now.toISOString(),
      paymentTransactions: (orderData.amountPaid ?? (orderData.paymentStatus === 'Paid' ? orderData.totalAmount : 0)) > 0
        ? [{
            amount: Math.min(orderData.totalAmount, orderData.amountPaid ?? orderData.totalAmount),
            recordedAt: now.toISOString(),
            paymentMethod: orderData.paymentMethod,
          }]
        : [],
      confirmationEmailSent: false,
      statusTimeline: [
        {
          status: initialStatus,
          timestamp: formattedDate,
          note: `Order placed via ${orderData.paymentMethod}. Awaiting Admin seller allocation.`,
          updatedBy: 'System Gateway'
        }
      ]
    };

    setOrders((prev) => [newOrder, ...prev.filter((order) => order.id !== newOrder.id)]);

    syncOrderToFirestore(newOrder).catch((err) => {
      console.warn('Firestore Order sync deferred:', err);
    });

    orderData.items.forEach((item) => {
      setProducts((prev) =>
        prev.map((p) =>
          p.id === item.productId
            ? { ...p, stockCount: Math.max(0, p.stockCount - item.quantity), inStock: p.stockCount - item.quantity > 0 }
            : p
        )
      );
    });

    clearCart();
    sendOrderPlacedEmails(newOrder).catch((e) => console.warn('[EmailService] Order emails deferred:', e));

    return newOrder;
  };

  const createOfflineOrder = async (
    orderData: Omit<Order, 'id' | 'trackingNumber' | 'statusTimeline' | 'createdAt' | 'userId' | 'componentListImageUrl' | 'componentListFilename'> & { createdAt?: string },
    componentListDataUrl: string,
    attachmentFilename: string,
    existingAttachmentUrl?: string
  ): Promise<Order> => {
    if (!auth.currentUser) {
      throw new Error('An admin must be signed in to create an offline order.');
    }

    const orderNum = Math.floor(10000 + Math.random() * 90000);
    const id = `ORD-${orderNum}`;
    const trackingNumber = `RTZ-IN-${orderNum}${Math.floor(10 + Math.random() * 90)}`;
    const now = new Date();
    const orderDate = orderData.createdAt ? new Date(orderData.createdAt) : now;
    if (!Number.isFinite(orderDate.getTime())) {
      throw new Error('Order creation date and time must be valid.');
    }
    const formattedDate = `${orderDate.getFullYear()}-${String(orderDate.getMonth() + 1).padStart(2, '0')}-${String(orderDate.getDate()).padStart(2, '0')} ${orderDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    const imageUrl = existingAttachmentUrl || await uploadImageDataUrl(componentListDataUrl, {
      folder: 'orders',
      resourceId: id,
      filename: attachmentFilename,
    });
    const amountPaid = Math.min(orderData.totalAmount, Math.max(0, orderData.amountPaid || 0));
    const balanceDue = Math.max(0, orderData.totalAmount - amountPaid);
    const initialStatus: OrderStatus = 'pending_assignment';
    const newOrder: Order = {
      ...orderData,
      id,
      trackingNumber,
      status: initialStatus,
      isOfflineOrder: true,
      componentListImageUrl: imageUrl,
      componentListFilename: attachmentFilename,
      amountPaid,
      balanceDue,
      paymentStatus: balanceDue === 0 ? 'Paid' : amountPaid > 0 ? 'Partially Paid' : 'Pending',
      paymentTransactions: amountPaid > 0 ? [{
        amount: amountPaid,
        recordedAt: now.toISOString(),
        paymentMethod: orderData.paymentMethod,
      }] : [],
      assignedSellerId: null,
      assignedSellerName: null,
      assignedAt: null,
      userId: auth.currentUser.uid,
      createdAt: orderDate.toISOString(),
      confirmationEmailSent: false,
      statusTimeline: [{
        status: initialStatus,
        timestamp: formattedDate,
        note: `Offline order created. ₹${amountPaid.toLocaleString('en-IN')} collected; ₹${balanceDue.toLocaleString('en-IN')} remaining. Awaiting Admin seller allocation.`,
        updatedBy: 'Admin',
      }],
    };

    await syncOrderToFirestore(newOrder);
    setOrders((prev) => [newOrder, ...prev.filter((order) => order.id !== newOrder.id)]);
    sendOrderPlacedEmails(newOrder).catch((error) =>
      console.warn('[EmailService] Offline order notification deferred:', error)
    );
    showToast('Offline Order Created', `${id} is ready for seller assignment.`, 'success');
    return newOrder;
  };

  const collectOfflineOrderPayment = async (
    orderId: string,
    amount: number,
    deliverAfterPayment = false
  ): Promise<void> => {
    const currentOrder = orders.find((order) => order.id === orderId);
    if (!currentOrder || !currentOrder.isOfflineOrder) {
      throw new Error(`Offline order ${orderId} could not be found.`);
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('Enter a payment amount greater than zero.');
    }

    const currentBalance = Number((currentOrder.balanceDue ?? Math.max(
      0,
      currentOrder.totalAmount - (currentOrder.amountPaid || 0)
    )).toFixed(2));
    if (amount > currentBalance) {
      throw new Error(`The collected amount cannot exceed the remaining balance of ₹${currentBalance.toLocaleString('en-IN')}.`);
    }

    const amountPaid = Number(((currentOrder.amountPaid || 0) + amount).toFixed(2));
    const balanceDue = Number(Math.max(0, currentOrder.totalAmount - amountPaid).toFixed(2));
    if (deliverAfterPayment && balanceDue > 0) {
      throw new Error(`Please collect the remaining ₹${balanceDue.toLocaleString('en-IN')} before completing delivery.`);
    }

    const now = new Date();
    const formattedDate = `${now.toISOString().split('T')[0]} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    const status = deliverAfterPayment ? 'delivered' : currentOrder.status;
    const updatedOrder: Order = {
      ...currentOrder,
      amountPaid,
      balanceDue,
      paymentTransactions: [
        ...(currentOrder.paymentTransactions || []),
        {
          amount,
          recordedAt: now.toISOString(),
          paymentMethod: currentOrder.paymentMethod,
        },
      ],
      paymentStatus: balanceDue === 0 ? 'Paid' : 'Partially Paid',
      status,
      statusTimeline: [
        ...currentOrder.statusTimeline,
        {
          status,
          timestamp: formattedDate,
          note: deliverAfterPayment
            ? `Collected final payment of ₹${amount.toLocaleString('en-IN')}. Order delivered and fully paid.`
            : `Collected offline payment of ₹${amount.toLocaleString('en-IN')}. ₹${balanceDue.toLocaleString('en-IN')} remains due.`,
          updatedBy: 'Admin',
        },
      ],
    };

    await syncOrderToFirestore(updatedOrder);
    setOrders((prev) => prev.map((order) => order.id === orderId ? updatedOrder : order));
    showToast(
      deliverAfterPayment ? 'Order Delivered' : 'Payment Recorded',
      deliverAfterPayment
        ? `${orderId} is fully paid and delivered.`
        : `₹${amount.toLocaleString('en-IN')} recorded; ₹${balanceDue.toLocaleString('en-IN')} remains due.`,
      'success'
    );
  };

  const deleteOrder = async (orderId: string) => {
    await deleteOrderFromFirestore(orderId);
    setOrders((prev) => prev.filter((order) => order.id !== orderId));
    showToast('Order Deleted', `Order ${orderId} was permanently removed.`, 'warning');
  };

  const placeOrderWithCoupon = async (
    orderData: Omit<Order, 'id' | 'trackingNumber' | 'statusTimeline' | 'createdAt'>,
    userId?: string
  ): Promise<{ success: boolean; order: Order; error?: string }> => {
    const orderNum = Math.floor(10000 + Math.random() * 90000);
    const id = `ORD-${orderNum}`;
    const trackingNumber = `RTZ-IN-${orderNum}${Math.floor(10 + Math.random() * 90)}`;
    const now = new Date();
    const formattedDate = `${now.toISOString().split('T')[0]} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;

    const initialStatus: OrderStatus = orderData.status || 'pending_assignment';

    const preparedOrder: Order = {
      ...orderData,
      id,
      trackingNumber,
      status: initialStatus,
      assignedSellerId: orderData.assignedSellerId ?? null,
      assignedSellerName: orderData.assignedSellerName ?? null,
      assignedAt: orderData.assignedAt ?? null,
      createdAt: now.toISOString(),
      paymentTransactions: (orderData.amountPaid ?? (orderData.paymentStatus === 'Paid' ? orderData.totalAmount : 0)) > 0
        ? [{
            amount: Math.min(orderData.totalAmount, orderData.amountPaid ?? orderData.totalAmount),
            recordedAt: now.toISOString(),
            paymentMethod: orderData.paymentMethod,
          }]
        : [],
      confirmationEmailSent: false,
      statusTimeline: [
        {
          status: initialStatus,
          timestamp: formattedDate,
          note: `Order placed via ${orderData.paymentMethod}. Awaiting Admin seller allocation.`,
          updatedBy: 'System Gateway'
        }
      ]
    };

    const txResult = await placeOrderWithCouponTransaction({
      order: preparedOrder,
      couponCode: appliedCoupon?.code,
      userId: userId || orderData.customer.email || 'guest_checkout'
    });

    if (!txResult.success) {
      return { success: false, order: preparedOrder, error: txResult.error };
    }

    const finalizedOrder: Order = {
      ...preparedOrder,
      discount: couponDiscount,
      discountAmount: couponDiscount,
      couponCode: appliedCoupon?.code,
      finalTotal: preparedOrder.totalAmount,
      userId: userId || orderData.customer.email,
    };

    setOrders((prev) => [finalizedOrder, ...prev.filter((order) => order.id !== finalizedOrder.id)]);

    orderData.items.forEach((item) => {
      setProducts((prev) =>
        prev.map((p) =>
          p.id === item.productId
            ? { ...p, stockCount: Math.max(0, p.stockCount - item.quantity), inStock: p.stockCount - item.quantity > 0 }
            : p
        )
      );
    });

    clearCart();
    setAppliedCoupon(null);
    setCouponDiscount(0);
    sendOrderPlacedEmails(finalizedOrder).catch((e) => console.warn('[EmailService] Order emails deferred:', e));

    return { success: true, order: finalizedOrder };
  };

  const assignSellerToOrder = async (
    orderId: string,
    sellerId: string,
    sellerName: string,
    notes?: string
  ): Promise<void> => {
    const now = new Date();
    const formattedDate = `${now.toISOString().split('T')[0]} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    const currentOrder = orders.find((order) => order.id === orderId);

    if (!currentOrder) {
      throw new Error(`Order ${orderId} could not be found.`);
    }

    const isCurrentPending = !currentOrder.assignedSellerId || currentOrder.status === 'pending_assignment' || currentOrder.status === 'placed';
    const nextStatus: OrderStatus = isCurrentPending || (currentOrder.assignedSellerId && currentOrder.status === 'pending_assignment') ? 'assigned' : currentOrder.status;
    const newTimelineEntry = {
      status: nextStatus,
      timestamp: formattedDate,
      note: notes ? `Assigned to ${sellerName} by Admin. Note: ${notes}` : `Assigned to fulfillment seller: ${sellerName} by Admin.`,
      updatedBy: 'Admin Operations'
    };
    const updatedOrder = {
      ...currentOrder,
      status: nextStatus,
      assignedSellerId: sellerId,
      assignedSellerName: sellerName,
      assignedAt: now.toISOString(),
      statusTimeline: [...currentOrder.statusTimeline, newTimelineEntry]
    };

    await syncOrderToFirestore(updatedOrder);
    setOrders((prev) => prev.map((order) => order.id === orderId ? updatedOrder : order));

    const matchedSeller = availableSellers.find((s) => s.id === sellerId) || {
      id: sellerId,
      name: sellerName,
      email: 'seller@semixlabs.com',
      phone: '+91 98765 43210',
      warehouseHub: 'Regional Warehouse Hub',
      gstin: '29ABCDE1234F1Z5',
      rating: 4.9,
    };
    sendSellerAssignmentEmail(updatedOrder, matchedSeller, notes).catch((e) => console.warn('[EmailService] error:', e));

    showToast('Seller Assigned', `Order ${orderId} assigned to ${sellerName}.`, 'success');
  };

  const updateOrderStatus = (
    orderId: string,
    newStatus: OrderStatus,
    note?: string,
    updatedBy?: string,
    courierInfo?: { courier?: string; courierTrackingId?: string; packedBy?: string }
  ) => {
    const orderBeingUpdated = orders.find((order) => order.id === orderId);
    const unpaidBalance = orderBeingUpdated?.balanceDue ?? 0;
    if (
      newStatus === 'delivered' &&
      orderBeingUpdated?.isOfflineOrder &&
      unpaidBalance > 0
    ) {
      showToast(
        'Payment Collection Required',
        `Please collect ₹${unpaidBalance.toLocaleString('en-IN')} to complete order delivery.`,
        'warning'
      );
      return;
    }

    const now = new Date();
    const formattedDate = `${now.toISOString().split('T')[0]} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;

    setOrders((prev) =>
      prev.map((order) => {
        if (order.id === orderId) {
          const defaultNote = newStatus === 'packed' ? 'Packaged into secure carton.' : newStatus === 'shipped' ? 'Handed over to carrier.' : 'Status updated.';
          const newTimeline = [
            ...order.statusTimeline,
            {
              status: newStatus,
              timestamp: formattedDate,
              note: note || defaultNote,
              updatedBy: updatedBy || 'Team Fulfillment'
            }
          ];

          const updatedOrder = {
            ...order,
            status: newStatus,
            statusTimeline: newTimeline,
            ...(courierInfo?.courier && { courier: courierInfo.courier }),
            ...(courierInfo?.courierTrackingId && { courierTrackingId: courierInfo.courierTrackingId }),
            ...(courierInfo?.packedBy && { packedBy: courierInfo.packedBy })
          };
          syncOrderToFirestore(updatedOrder).catch((e) => console.warn('Firestore sync deferred:', e));
          return updatedOrder;
        }
        return order;
      })
    );

    showToast('Order Status Advanced', `Order ${orderId} marked as ${newStatus.toUpperCase()}`, 'success');
  };

  const adminOverrideOrder = (orderId: string, updates: Partial<Order>) => {
    setOrders((prev) =>
      prev.map((o) => {
        if (o.id === orderId) {
          const updated = { ...o, ...updates };
          syncOrderToFirestore(updated).catch((e) => console.warn('Firestore sync deferred:', e));
          return updated;
        }
        return o;
      })
    );
    showToast('Order Overridden', `Admin changes applied to ${orderId}`, 'info');
  };

  const flagMissingOrderItems = (
    orderId: string,
    missingItems: Array<{ productId: string; sku: string; name: string; quantity: number; reason?: string }>,
    note?: string
  ) => {
    if (!missingItems.length) return;

    setOrders((prev) =>
      prev.map((order) => {
        if (order.id !== orderId) return order;

        const updatedOrder: Order = {
          ...order,
          missingItems: missingItems.map((item) => ({
            productId: item.productId,
            sku: item.sku,
            name: item.name,
            quantity: item.quantity,
            reason: item.reason || 'Marked unavailable',
          })),
          statusTimeline: [
            ...order.statusTimeline,
            {
              status: order.status,
              timestamp: new Date().toISOString(),
              note: note || `Items flagged unavailable at hub.`,
              updatedBy: order.assignedSellerName || 'Seller Hub',
            },
          ],
        };

        syncOrderToFirestore(updatedOrder).catch((e) => console.warn('Shortage sync error:', e));
        return updatedOrder;
      })
    );

    showToast('Shortage Reported', `${missingItems.length} component(s) flagged as unavailable.`, 'warning');
  };

  const reportEscalation = (issueData: Omit<EscalationIssue, 'id' | 'createdAt' | 'status'>) => {
    const id = `ESC-${Math.floor(400 + Math.random() * 500)}`;
    const newIssue: EscalationIssue = {
      ...issueData,
      id,
      status: 'open',
      createdAt: new Date().toISOString()
    };
    setEscalations((prev) => [newIssue, ...prev]);
    showToast('Discrepancy Escalated', `Ticket #${id} dispatched to Admin queue`, 'warning');
  };

  const resolveEscalation = (id: string, resolutionNote: string, resolvedBy: string) => {
    setEscalations((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              status: 'resolved',
              resolutionNote,
              resolvedAt: new Date().toISOString(),
              resolvedBy
            }
          : item
      )
    );
    showToast('Escalation Resolved', `Ticket #${id} marked as resolved`, 'success');
  };

  const addStaff = (memberData: Omit<StaffMember, 'id' | 'lastActive'>) => {
    const id = `STF-${Math.floor(10 + Math.random() * 90)}`;
    const newMember: StaffMember = {
      ...memberData,
      id,
      lastActive: 'Just added'
    };
    setStaff((prev) => [...prev, newMember]);
    void syncRecordToFirestore('staff', id, newMember as unknown as Record<string, unknown>);
    showToast('Staff Access Granted', `${newMember.name} added as ${newMember.role.toUpperCase()}`, 'success');
  };

  const toggleStaffStatus = (id: string) => {
    setStaff((prev) =>
      prev.map((m) => (m.id === id ? { ...m, active: !m.active } : m))
    );
    const member = staff.find((item) => item.id === id);
    if (member) void syncRecordToFirestore('staff', id, { ...member, active: !member.active });
  };

  const resetDemoData = () => {
    setCart([]);
    setWishlist([]);
    setCompareList([]);
    showToast('Reset Complete', 'Default hardware catalog & projects restored', 'info');
  };

  const contextValue = React.useMemo(() => ({
    currentRole,
    setCurrentRole,
    products,
    categories,
    updateCategoryImage,
    resetCategoryImage,
    updateProductStock,
    updateProduct,
    assignHomepageProduct,
    addProduct,
    deleteProduct,
    isProductSyncing,
    isProductsLoading,
    loadAllProducts,
    loadProductsPage,
    loadProductsByIds,
    syncAllProductsToFirebase,
    banners,
    addBanner,
    updateBanner,
    deleteBanner,
    reorderBanners,
    toggleBannerActive,
    resetBannersToDefault,
    cart,
    addToCart,
    updateCartQuantity,
    removeFromCart,
    clearCart,
    cartItemCount,
    cartSubtotal,
    calculateAppliedPrice,
    appliedCoupon,
    couponDiscount,
    applyCoupon,
    removeCoupon,
    placeOrderWithCoupon,
    wishlist,
    toggleWishlist,
    isInWishlist,
    compareList,
    addToCompare,
    removeFromCompare,
    clearCompare,
    isComparing,
    orders,
    availableSellers,
    addAvailableSeller,
    updateAvailableSeller,
    removeAvailableSeller,
    sellerBonuses,
    updateSellerBonus,
    getSellerBonus,
    createOrder,
    createOfflineOrder,
    collectOfflineOrderPayment,
    deleteOrder,
    assignSellerToOrder,
    updateOrderStatus,
    adminOverrideOrder,
    flagMissingOrderItems,
    escalations,
    reportEscalation,
    resolveEscalation,
    staff,
    addStaff,
    toggleStaffStatus,
    bulkEnquiries,
    submitBulkEnquiry,
    customProjects,
    submitCustomProject,
    updateCustomProjectStatus,
    addCustomProjectReply,
    adminNotifications,
    markAdminNotificationRead,
    searchQuery,
    setSearchQuery,
    toasts,
    showToast,
    removeToast,
    resetDemoData,
    isFirebaseLive
  }), [
    currentRole,
    products,
    categories,
    cart,
    cartItemCount,
    cartSubtotal,
    appliedCoupon,
    couponDiscount,
    wishlist,
    compareList,
    orders,
    availableSellers,
    sellerBonuses,
    escalations,
    staff,
    bulkEnquiries,
    customProjects,
    adminNotifications,
    searchQuery,
    toasts,
    isFirebaseLive,
    isProductSyncing,
    isProductsLoading,
    loadAllProducts,
    loadProductsByIds,
    updateCategoryImage,
    resetCategoryImage,
    updateProductStock,
    updateProduct,
    assignHomepageProduct,
    addProduct,
    deleteProduct,
    syncAllProductsToFirebase,
    banners,
    addBanner,
    updateBanner,
    deleteBanner,
    reorderBanners,
    toggleBannerActive,
    resetBannersToDefault,
    addToCart,
    updateCartQuantity,
    removeFromCart,
    clearCart,
    calculateAppliedPrice,
    applyCoupon,
    removeCoupon,
    placeOrderWithCoupon,
    toggleWishlist,
    isInWishlist,
    addToCompare,
    removeFromCompare,
    clearCompare,
    isComparing,
    addAvailableSeller,
    updateAvailableSeller,
    removeAvailableSeller,
    updateSellerBonus,
    getSellerBonus,
    createOrder,
    createOfflineOrder,
    collectOfflineOrderPayment,
    assignSellerToOrder,
    updateOrderStatus,
    adminOverrideOrder,
    flagMissingOrderItems,
    reportEscalation,
    resolveEscalation,
    addStaff,
    toggleStaffStatus,
    submitBulkEnquiry,
    submitCustomProject,
    updateCustomProjectStatus,
    addCustomProjectReply,
    markAdminNotificationRead,
    setSearchQuery,
    showToast,
    removeToast,
    resetDemoData,
  ]);

  return (
    <AppContext.Provider value={contextValue}>
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};