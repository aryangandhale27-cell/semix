import type { CartItem, Order, Product, UserRole } from '../types';

const MEASUREMENT_ID = 'G-J1WT41Y4S4';
const CONSENT_STORAGE_KEY = 'semix-analytics-consent-v1';
const PURCHASE_STORAGE_PREFIX = 'semix-ga4-purchase-';
const PRIVACY_PREFERENCES_EVENT = 'semix:open-analytics-preferences';

type AnalyticsConsent = 'granted' | 'denied';
type AnalyticsItem = Record<string, string | number | undefined>;
type AnalyticsParameters = Record<string, unknown>;

declare global {
  interface Window {
    dataLayer?: unknown[][];
    gtag?: (...args: unknown[]) => void;
  }
}

function readStoredConsent(): AnalyticsConsent | null {
  if (typeof window === 'undefined') return null;

  try {
    const stored = window.localStorage.getItem(CONSENT_STORAGE_KEY);
    return stored === 'granted' || stored === 'denied' ? stored : null;
  } catch (error) {
    console.warn('[Analytics] Could not read analytics consent:', error);
    return null;
  }
}

let consent = readStoredConsent();
let sessionReady = false;
let sessionRole: UserRole | null = null;
let tagInitialized = false;
let scriptRequested = false;
let currentPagePath: string | null = null;
let lastSentPagePath: string | null = null;
const trackedPurchases = new Set<string>();

function isInternalRole(role: UserRole | null): boolean {
  return role !== null && role !== 'customer';
}

function hasAnalyticsAccess(roleOverride?: UserRole): boolean {
  if (!import.meta.env.PROD) return false;
  if (roleOverride) return roleOverride === 'customer';
  return sessionReady && !isInternalRole(sessionRole);
}

function setGoogleAnalyticsDisabled(disabled: boolean): void {
  if (typeof window === 'undefined') return;
  Reflect.set(window, `ga-disable-${MEASUREMENT_ID}`, disabled);
}

function isInternalPath(pathname: string): boolean {
  return /^\/(admin|seller|team)(\/|$)/i.test(pathname);
}

function safePagePath(pathname: string): string {
  const segments = pathname.split('/').map((segment) => {
    let decodedSegment = segment;
    try {
      decodedSegment = decodeURIComponent(segment);
    } catch (error) {
      console.warn('[Analytics] Could not decode a page path segment:', error);
    }

    if (
      /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(decodedSegment) ||
      containsPossiblePhoneNumber(decodedSegment)
    ) {
      return ':redacted';
    }
    return segment;
  });
  const safePath = segments.join('/');
  return safePath.startsWith('/') ? safePath : `/${safePath}`;
}

function safePageReferrer(): string | undefined {
  if (typeof document === 'undefined' || !document.referrer) return undefined;
  try {
    const referrer = new URL(document.referrer);
    return `${referrer.origin}${safePagePath(referrer.pathname)}`;
  } catch (error) {
    console.warn('[Analytics] Could not parse page referrer:', error);
    return undefined;
  }
}

function pageParameters(pathname: string): Record<string, string> {
  const pagePath = safePagePath(pathname);
  const pageTitle = document.title;
  return {
    page_location: `${window.location.origin}${pagePath}`,
    page_path: pagePath,
    page_title:
      /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(pageTitle) ||
      containsPossiblePhoneNumber(pageTitle)
        ? 'SEMIX LABS'
        : pageTitle.slice(0, 200),
    page_referrer: safePageReferrer() || '',
  };
}

function initializeGoogleTag(roleOverride?: UserRole): boolean {
  if (!hasAnalyticsAccess(roleOverride) || typeof window === 'undefined') return false;

  setGoogleAnalyticsDisabled(false);

  if (!tagInitialized) {
    const dataLayer = window.dataLayer || [];
    window.dataLayer = dataLayer;
    window.gtag = (...args: unknown[]) => {
      dataLayer.push(args);
    };

    window.gtag('consent', 'default', {
      analytics_storage: 'denied',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
    });
    window.gtag('js', new Date());
    if (consent === 'granted') {
      window.gtag('consent', 'update', { analytics_storage: 'granted' });
    }
    const initialPageParameters = pageParameters(currentPagePath || window.location.pathname);
    window.gtag('config', MEASUREMENT_ID, {
      ...initialPageParameters,
      send_page_view: false,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
    });
    tagInitialized = true;
  } else {
    window.gtag?.('consent', 'update', {
      analytics_storage: consent === 'granted' ? 'granted' : 'denied',
    });
  }

  if (!scriptRequested) {
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${MEASUREMENT_ID}`;
    script.onload = () => {
      scriptRequested = true;
    };
    script.onerror = () => {
      scriptRequested = false;
      console.error('[Analytics] Could not load the Google tag.');
    };
    scriptRequested = true;
    document.head.appendChild(script);
  }

  return true;
}

function sendCurrentPageView(): void {
  if (!currentPagePath || isInternalPath(currentPagePath) || lastSentPagePath === currentPagePath) return;
  if (!initializeGoogleTag() || typeof window === 'undefined' || !window.gtag) return;

  const parameters = pageParameters(currentPagePath);

  window.gtag('config', MEASUREMENT_ID, {
    ...parameters,
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  });
  window.gtag('event', 'page_view', parameters);
  lastSentPagePath = currentPagePath;
}

function emitEvent(
  eventName: string,
  parameters: AnalyticsParameters,
  roleOverride?: UserRole
): boolean {
  if (!initializeGoogleTag(roleOverride) || typeof window === 'undefined' || !window.gtag) return false;
  window.gtag('event', eventName, parameters);
  return true;
}

function safeCatalogText(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed || /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(trimmed)) return undefined;
  if (containsPossiblePhoneNumber(trimmed)) return undefined;
  return trimmed.slice(0, 100);
}

function containsPossiblePhoneNumber(value: string): boolean {
  return /\+?\d(?:[\s().-]*\d){7,}/.test(value);
}

function productItem(
  product: Product,
  quantity = 1,
  price = product.price,
  index?: number
): AnalyticsItem {
  return {
    item_id: safeCatalogText(product.id),
    item_name: safeCatalogText(product.name),
    item_brand: safeCatalogText(product.brand),
    item_category: safeCatalogText(product.category),
    item_variant: safeCatalogText(product.sku),
    price,
    quantity,
    ...(index === undefined ? {} : { index }),
  };
}

function cartItems(items: CartItem[]): AnalyticsItem[] {
  return items.map((item) => productItem(
    item.product,
    item.quantity,
    item.appliedUnitPrice
  ));
}

function validNumber(value: number | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function getAnalyticsConsent(): AnalyticsConsent | null {
  return consent;
}

export function setAnalyticsConsent(nextConsent: AnalyticsConsent): void {
  consent = nextConsent;
  try {
    window.localStorage.setItem(CONSENT_STORAGE_KEY, nextConsent);
  } catch (error) {
    console.warn('[Analytics] Could not store analytics consent:', error);
  }

  window.gtag?.('consent', 'update', { analytics_storage: nextConsent });
  if (nextConsent === 'denied') return;
  sendCurrentPageView();
}

export function setAnalyticsSession(ready: boolean, role: UserRole | null): void {
  sessionReady = ready;
  sessionRole = role;
  if (!hasAnalyticsAccess()) {
    setGoogleAnalyticsDisabled(true);
    return;
  }
  sendCurrentPageView();
}

export function trackPageView(pathname: string): void {
  currentPagePath = pathname;
  sendCurrentPageView();
}

export function openAnalyticsPreferences(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(PRIVACY_PREFERENCES_EVENT));
  }
}

export function analyticsPreferencesEventName(): string {
  return PRIVACY_PREFERENCES_EVENT;
}

export function trackViewItemList(
  products: Product[],
  listId: string,
  listName: string
): boolean {
  if (products.length === 0) return false;
  return emitEvent('view_item_list', {
    item_list_id: safeCatalogText(listId),
    item_list_name: safeCatalogText(listName),
    items: products.map((product, index) => productItem(product, 1, product.price, index)),
  });
}

export function trackSelectItem(
  product: Product,
  listId = 'product_cards',
  listName = 'Product recommendations',
  index?: number
): boolean {
  return emitEvent('select_item', {
    item_list_id: safeCatalogText(listId),
    item_list_name: safeCatalogText(listName),
    items: [productItem(product, 1, product.price, index)],
  });
}

export function trackViewItem(product: Product): boolean {
  return emitEvent('view_item', {
    currency: 'INR',
    value: product.price,
    items: [productItem(product)],
  });
}

export function trackAddToCart(product: Product, quantity: number, unitPrice: number): boolean {
  return emitEvent('add_to_cart', {
    currency: 'INR',
    value: unitPrice * quantity,
    items: [productItem(product, quantity, unitPrice)],
  });
}

export function trackRemoveFromCart(item: CartItem): boolean {
  return emitEvent('remove_from_cart', {
    currency: 'INR',
    value: item.appliedUnitPrice * item.quantity,
    items: [productItem(item.product, item.quantity, item.appliedUnitPrice)],
  });
}

export function trackViewCart(
  items: CartItem[],
  value: number,
  couponCode?: string
): boolean {
  if (items.length === 0) return false;
  return emitEvent('view_cart', {
    currency: 'INR',
    value,
    ...(couponCode ? { coupon: safeCatalogText(couponCode) } : {}),
    items: cartItems(items),
  });
}

export function trackBeginCheckout(
  items: CartItem[],
  value: number,
  shipping: number,
  tax: number,
  couponCode?: string
): boolean {
  if (items.length === 0) return false;
  return emitEvent('begin_checkout', {
    currency: 'INR',
    value,
    shipping,
    tax,
    ...(couponCode ? { coupon: safeCatalogText(couponCode) } : {}),
    items: cartItems(items),
  });
}

export function trackAddShippingInfo(
  items: CartItem[],
  value: number,
  shipping: number,
  tax: number,
  couponCode?: string
): boolean {
  if (items.length === 0) return false;
  return emitEvent('add_shipping_info', {
    currency: 'INR',
    value,
    shipping,
    tax,
    ...(couponCode ? { coupon: safeCatalogText(couponCode) } : {}),
    items: cartItems(items),
  });
}

export function trackAddPaymentInfo(
  items: CartItem[],
  value: number,
  paymentMethod: string,
  couponCode?: string
): boolean {
  if (items.length === 0) return false;
  return emitEvent('add_payment_info', {
    currency: 'INR',
    value,
    payment_type: paymentMethod,
    ...(couponCode ? { coupon: safeCatalogText(couponCode) } : {}),
    items: cartItems(items),
  });
}

export function trackPurchase(order: Order, isTestTransaction = false): boolean {
  if (
    typeof window === 'undefined' ||
    !order.id ||
    order.isOfflineOrder ||
    isTestTransaction ||
    order.items.length === 0 ||
    !hasAnalyticsAccess()
  ) {
    return false;
  }

  const transactionTotal = validNumber(order.finalTotal) ?? validNumber(order.totalAmount);
  const shipping = validNumber(order.shippingFee);
  const tax = validNumber(order.tax);
  if (transactionTotal === undefined || shipping === undefined || tax === undefined) return false;

  if (trackedPurchases.has(order.id)) return false;
  const storageKey = `${PURCHASE_STORAGE_PREFIX}${encodeURIComponent(order.id)}`;
  try {
    if (window.localStorage.getItem(storageKey) === '1') {
      trackedPurchases.add(order.id);
      return false;
    }
  } catch (error) {
    console.warn('[Analytics] Could not check purchase deduplication storage:', error);
  }

  const sent = emitEvent('purchase', {
    transaction_id: order.id,
    currency: 'INR',
    value: Math.max(0, transactionTotal - shipping - tax),
    shipping,
    tax,
    ...(order.couponCode ? { coupon: safeCatalogText(order.couponCode) } : {}),
    ...(validNumber(order.discountAmount ?? order.discount) === undefined
      ? {}
      : { discount: validNumber(order.discountAmount ?? order.discount) }),
    items: order.items.map((item) => ({
      item_id: safeCatalogText(item.productId),
      item_name: safeCatalogText(item.name),
      item_variant: safeCatalogText(item.sku),
      price: item.price,
      quantity: item.quantity,
    })),
  });

  if (!sent) return false;
  trackedPurchases.add(order.id);
  try {
    window.localStorage.setItem(storageKey, '1');
  } catch (error) {
    console.warn('[Analytics] Could not persist purchase deduplication:', error);
  }
  return true;
}

export function trackSearch(query: string, resultCount?: number): boolean {
  const trimmedQuery = query.trim().slice(0, 100);
  if (!trimmedQuery) return false;

  return emitEvent('search', {
    search_term_redacted: true,
    search_query_length: trimmedQuery.length,
    ...(validNumber(resultCount) === undefined ? {} : { result_count: resultCount }),
  });
}

export function trackCategoryView(categoryName: string): boolean {
  return emitEvent('view_category', {
    item_category: safeCatalogText(categoryName),
  });
}

export function trackOutOfStockInteraction(
  product: Product,
  interactionType: 'view' | 'select'
): boolean {
  if (product.inStock && product.stockCount > 0) return false;
  return emitEvent('out_of_stock_product_interaction', {
    interaction_type: interactionType,
    items: [productItem(product)],
  });
}

export function trackCouponApplied(code: string, discount: number, cartValue: number): boolean {
  return emitEvent('coupon_applied', {
    currency: 'INR',
    coupon: safeCatalogText(code),
    discount,
    value: Math.max(0, cartValue - discount),
  });
}

export function trackAuthSuccess(
  eventName: 'login' | 'sign_up',
  role: UserRole,
  method: 'email' | 'google'
): boolean {
  if (role !== 'customer') return false;
  return emitEvent(eventName, { method }, 'customer');
}
