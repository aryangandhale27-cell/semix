import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import { transform } from 'esbuild';
import type { Product } from '../src/types';

test('product views route a complete item payload to the GA4 measurement ID', async () => {
  const source = await readFile(resolve('src/services/analyticsService.ts'), 'utf8');
  const { code } = await transform(source, {
    loader: 'ts',
    format: 'cjs',
    define: { 'import.meta.env.PROD': 'true' },
  });
  const dataLayer: ArrayLike<unknown>[] = [];
  const window = {
    dataLayer,
    location: { origin: 'https://store.example', pathname: '/product/product-123' },
    localStorage: { getItem: () => 'granted' },
  };
  const document = {
    title: 'Product detail',
    referrer: '',
    head: { appendChild: () => undefined },
    createElement: () => ({ setAttribute: () => undefined }),
  };
  const module = { exports: {} as Record<string, unknown> };
  runInNewContext(code, { module, exports: module.exports, window, document, console, URL });

  const analytics = module.exports as {
    setAnalyticsSession: (ready: boolean, role: null) => void;
    trackViewItem: (product: Product) => boolean;
  };
  const product: Product = {
    id: 'product-123',
    sku: 'SKU-123',
    name: 'Test Product',
    brand: 'Test Brand',
    category: 'Components',
    subcategory: 'Sensors',
    price: 149.5,
    originalPrice: 199,
    inStock: true,
    stockCount: 10,
    minOrderQty: 1,
    rating: 5,
    reviewCount: 0,
    image: '',
    images: [],
    shortDescription: '',
    description: '',
    specifications: [],
    bulkTiers: [],
    tags: [],
    locationBin: '',
  };

  analytics.setAnalyticsSession(true, null);
  assert.equal(analytics.trackViewItem(product), true);

  const eventCommand = dataLayer
    .map((command) => Array.from(command as ArrayLike<unknown>))
    .find((command) => command[0] === 'event' && command[1] === 'view_item');
  assert.ok(eventCommand);
  const parameters = JSON.parse(JSON.stringify(eventCommand[2])) as {
    send_to: string;
    currency: string;
    value: number;
    items: Array<{ item_id: string; item_name: string; price: number }>;
  };

  assert.equal(parameters.send_to, 'G-J1WT41Y4S4');
  assert.equal(parameters.currency, 'INR');
  assert.equal(parameters.value, 149.5);
  assert.deepEqual(parameters.items, [
    { item_id: 'product-123', item_name: 'Test Product', price: 149.5, quantity: 1, item_brand: 'Test Brand', item_category: 'Components', item_variant: 'SKU-123' },
  ]);
});
