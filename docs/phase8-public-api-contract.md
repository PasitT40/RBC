# Phase 8 Public API Contract

Project: Camera Marketplace Public Catalog

This document defines the public read API contract for the customer-facing catalog in Phase 8.
It extends the rules in [`docs/public-catalog.spec.md`](./public-catalog.spec.md), [`docs/firestore.spec.md`](./firestore.spec.md), and [`docs/security-boundaries.md`](./security-boundaries.md).

## Objective

Expose only frontend-safe catalog data through a controlled backend read layer.

The public website must not read private operational Firestore collections directly from the browser.

## Current deployment constraint

The current backoffice deployment uses static Nuxt generation plus Firebase Hosting.

Because of that, Phase 8 should introduce a separate runtime-backed API layer for `/api/**`, for example:

- Firebase Functions v2
- Cloud Run
- another trusted server runtime with Firebase Admin SDK

Do not assume Nuxt server routes inside the current static Hosting deployment are sufficient by themselves.

## Source of truth

Public API responses derive from:

- `products`
- `categories`
- `brands`
- `category_brands`
- `settings/site`

Public API responses must not depend on:

- `orders`
- `dashboard_stats`
- `dashboard_brand_stats`
- `stats_ledger`
- `owners`

## Central visibility rule

A product is public-visible only when all conditions are true:

- `show == true`
- `is_deleted == false`
- `status` is `ACTIVE`, `RESERVED` or `SOLD`

Which statuses each endpoint returns:

| Endpoint | ACTIVE | RESERVED | SOLD |
| --- | --- | --- | --- |
| `GET /api/products`, `GET /api/categories/:categorySlug/:brandSlug/products` | yes | yes | yes |
| `GET /api/products/:slug` | yes | yes | yes |
| `GET /api/search` | yes | no | no |

Clients tell them apart with `availability_status`, and can narrow lists with the `availability` parameter.

Hidden and soft-deleted products never appear in any endpoint, and their detail route returns `404 Not Found`.
A document without the `is_deleted` field is treated as not visible.

### Availability

| `products.status` | `availability_status` | `availability` parameter |
| --- | --- | --- |
| `ACTIVE` | `available` | `available` |
| `RESERVED` | `reserved` | `reserved` |
| `SOLD` | `sold` | `sold` |

## Public-safe field policy

Public API must return only fields required by catalog rendering and SEO.

Do not expose operational or internal-only fields such as:

- `cost_price`
- `is_sellable`
- `last_status_before_sold`
- `sold_at`
- `sold_price`
- `sold_channel`
- `sold_ref`
- `reservation_id`, and anything from the `reservations` collection (customer name, phone, deposit)
- internal audit or aggregate data

## Response conventions

All JSON responses should use:

- ISO 8601 strings for timestamps
- `null` for intentionally empty nullable fields when useful to clients
- stable object shapes for list and detail endpoints

Recommended response envelope for paginated list endpoints:

```json
{
  "items": [],
  "next_cursor": null,
  "has_more": false
}
```

Recommended response envelope for non-paginated single-resource endpoints:

```json
{
  "item": {}
}
```

Recommended error shape:

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "Product not found"
  }
}
```

## Shared serialized resource shapes

### Product card

Used by product listing endpoints.

```json
{
  "id": "product_123",
  "sku": "RBC-123",
  "name": "Canon AE-1 Program",
  "slug": "canon-ae-1-program",
  "category": {
    "id": "film-camera",
    "name": "Film Camera",
    "slug": "film-camera"
  },
  "brand": {
    "id": "canon",
    "name": "Canon",
    "slug": "canon"
  },
  "sell_price": 12900,
  "cover_image": "https://storage.googleapis.com/example/products/product_123/cover.webp",
  "condition": 4.5,
  "availability_status": "available",
  "updated_at": "2026-04-07T09:30:00.000Z"
}
```

Field notes:

- `condition` is a number from `0` to `5` in steps of `0.5`. It is `null` when the stored value is not a number (older products hold text such as `GOOD`).
- `sell_price`, `sku`, `cover_image`, `condition` and `updated_at` can be `null`.
- `availability_status` is `available`, `reserved` or `sold`.

### Product detail

Used by product detail endpoints.

```json
{
  "id": "product_123",
  "sku": "RBC-123",
  "name": "Canon AE-1 Program",
  "slug": "canon-ae-1-program",
  "category": {
    "id": "film-camera",
    "name": "Film Camera",
    "slug": "film-camera"
  },
  "brand": {
    "id": "canon",
    "name": "Canon",
    "slug": "canon"
  },
  "sell_price": 12900,
  "cover_image": "https://storage.googleapis.com/example/products/product_123/cover.webp",
  "images": [
    "https://storage.googleapis.com/example/products/product_123/cover.webp",
    "https://storage.googleapis.com/example/products/product_123/detail-2.webp"
  ],
  "condition": 4.5,
  "availability_status": "available",
  "shutter": "12450",
  "defect_detail": "มีรอยใช้งานเล็กน้อยที่มุมล่าง",
  "free_gift_detail": "สายคล้อง + ถ่าน",
  "tiktok_url": "https://www.tiktok.com/@example/video/123",
  "seo": {
    "title": "Canon AE-1 Program",
    "description": "Canon AE-1 Program สภาพ 4.5 ชัตเตอร์ 12450 มีรอยใช้งานเล็กน้อยที่มุมล่าง",
    "image": "https://storage.googleapis.com/example/products/product_123/cover.webp"
  },
  "updated_at": "2026-04-07T09:30:00.000Z"
}
```

Field notes, in addition to the product card:

- `shutter` is a string, because it can hold free text.
- `shutter`, `defect_detail`, `free_gift_detail` and `tiktok_url` are `null` when blank.
- `tiktok_url` is the product's TikTok link, as entered in the backoffice.

### Category summary

```json
{
  "id": "film-camera",
  "name": "Film Camera",
  "slug": "film-camera",
  "image_url": "https://storage.googleapis.com/example/categories/film-camera.webp",
  "order": 10,
  "seo": {
    "title": "Film Camera",
    "description": "รวมสินค้าหมวด Film Camera",
    "image": "https://storage.googleapis.com/example/categories/film-camera.webp"
  },
  "updated_at": "2026-04-07T08:00:00.000Z"
}
```

### Brand summary inside category navigation

This shape is derived from `category_brands` plus global `brands`.

```json
{
  "id": "canon",
  "name": "Canon",
  "slug": "canon",
  "image_url": "https://storage.googleapis.com/example/brands/canon.webp",
  "order": 20,
  "category_id": "film-camera",
  "category_slug": "film-camera",
  "updated_at": "2026-04-07T08:15:00.000Z"
}
```

## Endpoint contract

## `GET /api/search`

Returns active public-visible product cards matching a search query.

### Query parameters

- `q`
  - required
  - max length: `100`
  - normalized case-insensitively
- `limit`
  - optional
  - integer
  - default: `10`
  - max: `60`; a larger value is reduced to it. Versions before this release reduce it to `20`.

### Semantics

- Search only products where `show == true`, `is_deleted == false`, and `status == ACTIVE`.
- Search terms are matched against derived product search fields: `sku`, `name`, `slug`, `category_name`, and `brand_name`.
- Matching is case-insensitive.
- Matching is not limited to the beginning of the full product name. For example, `powershot` can match `Canon PowerShot G7X`.
- Multi-word queries require every normalized query term to match.
- For a multi-word query the API counts how many products match each term and reads the products of the rarest one first, up to 300. If that does not fill the page, or the count fails, it also reads up to 100 products matching any term.
- A single-word query reads up to 100 matching products, so a very common word may not return every match.
- Letters, numbers and combining marks are kept, so Thai vowels and tone marks are part of the word. Words inside a Thai phrase are found too, for example `ฟิล์ม` in `กล้องฟิล์ม`.
- If a query has Thai vowel or tone marks and the page is not full, the API also reads products by the older keywords, which dropped those marks. This finds products whose `search_keywords` have not been rebuilt. Only when nothing matches exactly are differences in these marks ignored.
- Reserved and sold products are not returned.
- The response is not paginated; clients should use `limit` for autocomplete-style result counts.
- There are no category, brand, price or condition parameters. The storefront filters the results itself, so it asks for `60`.

### Success response example

```json
{
  "items": [
    {
      "id": "product_456",
      "sku": "RBC-456",
      "name": "Canon PowerShot G7X",
      "slug": "canon-powershot-g7x",
      "category": {
        "id": "camera",
        "name": "Camera",
        "slug": "camera"
      },
      "brand": {
        "id": "canon",
        "name": "Canon",
        "slug": "canon"
      },
      "sell_price": 39990,
      "cover_image": "https://storage.googleapis.com/example/products/product_456/cover.webp",
      "condition": 5,
      "availability_status": "available",
      "updated_at": "2026-04-06T14:00:00.000Z"
    }
  ]
}
```

### Error cases

- `400 Bad Request`
  - missing or empty `q`
  - invalid numeric query parameters
  - `q` exceeds max length

## `GET /api/products`

Returns a paginated list of public-visible products.

### Query parameters

- `category`
  - optional
  - category slug
- `brand`
  - optional
  - brand slug
- `sort`
  - optional
  - supported values:
    - `updated_at_desc`
    - `sell_price_asc`
    - `sell_price_desc`
    - `condition_asc`
    - `condition_desc`
- `availability`
  - optional
  - `available`, `reserved` or `sold`
  - default: all three
- `limit`
  - optional
  - integer
  - default: `24`
  - max: `60`; larger values are reduced to `60`
- `cursor`
  - optional
  - opaque pagination cursor issued by the API
  - use it with the same `sort` and filters that produced it
- `minPrice`, `maxPrice`
  - optional
  - number, `0` or more
- `minCondition`, `maxCondition`
  - optional
  - number from `0` to `5`

Sort and filter rules:

- the default sort is `updated_at_desc`, `sell_price_asc` with a price filter, and `condition_asc` with a condition filter
- a price filter only works with `sell_price_asc` or `sell_price_desc`
- a condition filter only works with `condition_asc` or `condition_desc`
- price and condition filters cannot be combined
- any other combination returns `400 Bad Request`
- condition filters skip products whose stored condition is not a number

Paging rules:

- request the next page with `next_cursor` until `has_more` is `false`
- each product appears once, provided products do not change between requests

### Semantics

- Always apply the central product visibility rule.
- If `category` is present, resolve by `categories.slug` and require `is_active == true`.
- `brand` works with or without `category`.
- Several categories can each have their own brand document with the same slug. With `category`, the API uses the active brand mapped to that category in `category_brands`. Without it, the list covers every active brand with that slug.
- If both are present and no active mapping exists, return `404`.
- Do not derive category-brand membership directly from `products`.

### Success response example

```json
{
  "items": [
    {
      "id": "product_123",
      "sku": "RBC-123",
      "name": "Canon AE-1 Program",
      "slug": "canon-ae-1-program",
      "category": {
        "id": "film-camera",
        "name": "Film Camera",
        "slug": "film-camera"
      },
      "brand": {
        "id": "canon",
        "name": "Canon",
        "slug": "canon"
      },
      "sell_price": 12900,
      "cover_image": "https://storage.googleapis.com/example/products/product_123/cover.webp",
      "condition": 4.5,
      "availability_status": "available",
      "updated_at": "2026-04-07T09:30:00.000Z"
    },
    {
      "id": "product_456",
      "sku": "RBC-456",
      "name": "Canon A-1",
      "slug": "canon-a-1",
      "category": {
        "id": "film-camera",
        "name": "Film Camera",
        "slug": "film-camera"
      },
      "brand": {
        "id": "canon",
        "name": "Canon",
        "slug": "canon"
      },
      "sell_price": 14500,
      "cover_image": "https://storage.googleapis.com/example/products/product_456/cover.webp",
      "condition": 4,
      "availability_status": "available",
      "updated_at": "2026-04-06T14:00:00.000Z"
    }
  ],
  "next_cursor": "eyJ2IjoxLCJsYXN0IjoiMjAyNi0wNC0wNlQxNDowMDowMC4wMDBaIiwiaWQiOiJwcm9kdWN0XzQ1NiJ9",
  "has_more": true
}
```

### Error cases

- `400 Bad Request`
  - invalid `sort`
  - invalid numeric query parameters
  - invalid `availability`
  - a sort and filter combination that is not supported
  - malformed `cursor`, or a cursor issued for another sort
- `404 Not Found`
  - category slug not found
  - brand slug not found inside the given category

## `GET /api/products/:slug`

Returns one public-visible product detail.

### Semantics

- Resolve by `products.slug`.
- Apply the central product visibility rule after reading the product.
- If no matching public-visible product exists, return `404`.
- Hidden or deleted products with the same slug do not affect the result.
- Reserved and sold products are returned with their `availability_status`.

### Success response example

```json
{
  "item": {
    "id": "product_123",
    "sku": "RBC-123",
    "name": "Canon AE-1 Program",
    "slug": "canon-ae-1-program",
    "category": {
      "id": "film-camera",
      "name": "Film Camera",
      "slug": "film-camera"
    },
    "brand": {
      "id": "canon",
      "name": "Canon",
      "slug": "canon"
    },
    "sell_price": 12900,
    "cover_image": "https://storage.googleapis.com/example/products/product_123/cover.webp",
    "images": [
      "https://storage.googleapis.com/example/products/product_123/cover.webp",
      "https://storage.googleapis.com/example/products/product_123/detail-2.webp"
    ],
    "condition": 4.5,
    "availability_status": "available",
    "shutter": "12450",
    "defect_detail": "มีรอยใช้งานเล็กน้อยที่มุมล่าง",
    "free_gift_detail": "สายคล้อง + ถ่าน",
    "tiktok_url": "https://www.tiktok.com/@example/video/123",
    "seo": {
      "title": "Canon AE-1 Program",
      "description": "Canon AE-1 Program สภาพ 4.5 ชัตเตอร์ 12450 มีรอยใช้งานเล็กน้อยที่มุมล่าง",
      "image": "https://storage.googleapis.com/example/products/product_123/cover.webp"
    },
    "updated_at": "2026-04-07T09:30:00.000Z"
  }
}
```

### Not found response example

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "Product not found"
  }
}
```

### 404 conditions

- slug does not exist
- product is hidden
- product is soft-deleted

## `GET /api/categories`

Returns active public categories ordered for navigation.

### Semantics

- Read only `categories where is_active == true`
- Sort by `order asc`

### Success response example

```json
{
  "items": [
    {
      "id": "film-camera",
      "name": "Film Camera",
      "slug": "film-camera",
      "image_url": "https://storage.googleapis.com/example/categories/film-camera.webp",
      "order": 10,
      "seo": {
        "title": "Film Camera",
        "description": "รวมสินค้าหมวด Film Camera",
        "image": "https://storage.googleapis.com/example/categories/film-camera.webp"
      },
      "updated_at": "2026-04-07T08:00:00.000Z"
    },
    {
      "id": "digital-camera",
      "name": "Digital Camera",
      "slug": "digital-camera",
      "image_url": "https://storage.googleapis.com/example/categories/digital-camera.webp",
      "order": 20,
      "seo": {
        "title": "Digital Camera",
        "description": "รวมสินค้าหมวด Digital Camera",
        "image": "https://storage.googleapis.com/example/categories/digital-camera.webp"
      },
      "updated_at": "2026-04-07T08:10:00.000Z"
    }
  ]
}
```

## `GET /api/categories/:categorySlug`

Returns one active category resource for page metadata and route resolution.

### Semantics

- Resolve by `categories.slug`
- Require `is_active == true`
- If not found, return `404`

### Success response example

```json
{
  "item": {
    "id": "film-camera",
    "name": "Film Camera",
    "slug": "film-camera",
    "image_url": "https://storage.googleapis.com/example/categories/film-camera.webp",
    "order": 10,
    "seo": {
      "title": "Film Camera",
      "description": "รวมสินค้าหมวด Film Camera",
      "image": "https://storage.googleapis.com/example/categories/film-camera.webp"
    },
    "updated_at": "2026-04-07T08:00:00.000Z"
  }
}
```

## `GET /api/categories/:categorySlug/brands`

Returns active brand navigation for one active category.

### Semantics

- Resolve category by slug and require active category
- Read `category_brands` by `category_id` and `is_active == true`
- Sort by `category_brands.order asc`
- Join global brand metadata from `brands`
- Exclude inactive or missing global brands from the response

### Success response example

```json
{
  "items": [
    {
      "id": "canon",
      "name": "Canon",
      "slug": "canon",
      "image_url": "https://storage.googleapis.com/example/brands/canon.webp",
      "order": 10,
      "category_id": "film-camera",
      "category_slug": "film-camera",
      "updated_at": "2026-04-07T08:15:00.000Z"
    },
    {
      "id": "nikon",
      "name": "Nikon",
      "slug": "nikon",
      "image_url": "https://storage.googleapis.com/example/brands/nikon.webp",
      "order": 20,
      "category_id": "film-camera",
      "category_slug": "film-camera",
      "updated_at": "2026-04-07T08:20:00.000Z"
    }
  ]
}
```

### 404 conditions

- category slug not found
- category exists but is inactive

## `GET /api/categories/:categorySlug/:brandSlug/products`

Returns a paginated list of public-visible products inside one active category-brand route.

### Query parameters

- `sort`
- `limit`
- `cursor`
- `availability`
- `minPrice`, `maxPrice`
- `minCondition`, `maxCondition`

These have the same meaning and validation rules as `GET /api/products`.

### Semantics

- Resolve category by slug and require active category
- Resolve brand by slug and require an active brand. If several brands share the slug, use the one mapped to this category
- Verify active mapping exists in `category_brands`
- Query products by:
  - `category_id == category.id`
  - `brand_id == brand.id`
  - public visibility rule

### Success response example

```json
{
  "items": [
    {
      "id": "product_123",
      "sku": "RBC-123",
      "name": "Canon AE-1 Program",
      "slug": "canon-ae-1-program",
      "category": {
        "id": "film-camera",
        "name": "Film Camera",
        "slug": "film-camera"
      },
      "brand": {
        "id": "canon",
        "name": "Canon",
        "slug": "canon"
      },
      "sell_price": 12900,
      "cover_image": "https://storage.googleapis.com/example/products/product_123/cover.webp",
      "condition": 4.5,
      "availability_status": "available",
      "updated_at": "2026-04-07T09:30:00.000Z"
    }
  ],
  "next_cursor": null,
  "has_more": false
}
```

### 404 conditions

- category slug not found
- brand slug not found
- category-brand mapping missing
- category-brand mapping inactive

## `GET /api/brands`

Returns every active brand, sorted by `order asc`. Not paginated.

```json
{
  "items": [
    {
      "id": "canon",
      "name": "Canon",
      "slug": "canon",
      "image_url": "https://storage.googleapis.com/example/brands/canon.webp",
      "order": 10,
      "updated_at": "2026-04-07T08:15:00.000Z"
    }
  ]
}
```

A slug can appear more than once when several categories have their own brand with that slug. Use `id` as the key.

## `GET /api/settings/site`

Returns homepage banners and credit logos.

```json
{
  "item": {
    "banner_auto_slide_sec": 5,
    "banners": [
      { "id": "banner-1", "image_url": "https://storage.googleapis.com/example/site/banner-1.webp", "order": 1 }
    ],
    "credits": [
      { "id": "credit-1", "image_url": "https://storage.googleapis.com/example/site/credit-1.webp", "order": 1 }
    ]
  }
}
```

- Banners with `active == false` and entries without an image are left out.
- Both lists are sorted by `order`.
- If the settings document does not exist, the lists are empty and `banner_auto_slide_sec` is `5`.

## `GET /api/health`

Returns `environment`, `database_id` and `function_region` in `item`, with `Cache-Control: no-store`.

## Methods and CORS

- Every endpoint accepts `GET`, `HEAD` and `OPTIONS`. Other methods return `405` with an `Allow` header.
- Every response sends `Access-Control-Allow-Origin: *`.

## SEO fallback contract

Public API should return resolved SEO values rather than forcing every client to reconstruct them.

### Product fallback

- `seo.title = seo_title ?? name`
- `seo.description = seo_description ?? generated summary from name, condition, shutter, and defect_detail`
- `seo.image = seo_image ?? cover_image`

### Category fallback

- `seo.title = seo_title ?? name`
- `seo.description = seo_description ?? generated summary from category name`
- `seo.image = seo_image ?? image_url`

Brand responses do not include an `seo` object.

## Caching contract

Because inventory changes matter, launch caching should prefer freshness over long-lived caches.

Response headers:

- category and brand navigation:
  - `Cache-Control: public, s-maxage=300, stale-while-revalidate=1800`
- product lists:
  - `Cache-Control: public, s-maxage=60, stale-while-revalidate=300`
- product details:
  - `Cache-Control: public, s-maxage=30, stale-while-revalidate=120`
- search:
  - `Cache-Control: public, s-maxage=10, stale-while-revalidate=60`
- site settings:
  - `Cache-Control: public, s-maxage=60, stale-while-revalidate=300`
- every `404`:
  - `Cache-Control: public, s-maxage=15, stale-while-revalidate=30`

If the chosen runtime supports surrogate or edge cache tagging, cache invalidation may later be tied to product/category/brand writes.

## Query and index expectations

The API should keep launch filters and sorts intentionally small to control Firestore index growth.

At minimum, expect indexes for patterns equivalent to:

- `products: show, is_deleted, status, updated_at`
- `products: category_id, show, is_deleted, status, updated_at`
- `products: category_id, brand_id, show, is_deleted, status, updated_at`
- `products: show, is_deleted, status, sell_price`
- `products: category_id, show, is_deleted, status, sell_price`
- `products: category_id, brand_id, show, is_deleted, status, sell_price`
- `products: show, is_deleted, status, brand_id` with `updated_at`, `sell_price` or `condition`
- the first three patterns above with `condition` in place of `updated_at`
- `products: show, is_deleted, status, search_keywords CONTAINS`, used by both the search and its counts

Sorts need an index in each direction they support. Product detail filters only by equality and needs no composite index.

If query shapes change, update:

- `docs/public-catalog.spec.md`
- `firestore.indexes.json`
- this Phase 8 contract

## Validation and error policy

### `400 Bad Request`

Use when:

- query params are malformed
- numeric ranges are invalid
- unsupported sort values are requested
- a cursor is malformed
- the URL is malformed: invalid percent-encoding, or a path starting with `//`

### `404 Not Found`

Use when:

- category slug does not resolve to an active category
- brand slug does not resolve to an active brand
- category-brand mapping does not exist or is inactive
- product slug does not resolve to a public-visible product

### `500 Internal Server Error`

Use for unexpected backend failures only.

Do not leak Firestore internals or stack traces in production responses.

## Verification checklist for Phase 8

- hidden product detail returns `404`
- deleted product detail returns `404`
- reserved and sold product detail return `200` with the matching `availability_status`
- search returns only `available` products
- inactive category returns `404`
- inactive brand is excluded or returns `404` depending on route
- category-brand navigation comes from `category_brands`, not inferred from `products`
- list and detail responses never expose `cost_price` or internal lifecycle fields
- SEO fallback values are present when explicit SEO fields are blank
- pagination cursors are stable for the chosen sort modes

## Rollout

Every step below changes production. Deploy commands exist per environment: names ending in `:dev` reach only development and names ending in `:prod` reach only production. The old names `deploy:firestore`, `deploy:indexes` and `deploy:public-api` stop with a message.

Do not use `yarn deploy:backoffice:prod` for this release. It deploys everything at once, which skips the index wait and the backfill.

1. `yarn deploy:firestore:prod` (rules and indexes). Wait until every index shows as enabled in the Firebase console. A query whose index is still building fails.
2. `yarn deploy:hosting:prod` (backoffice only), so newly saved products get the new keywords.
3. `APP_ENV=production yarn data:backfill-product-search --allow-production`. This is a dry run. Check the database id and the number of updates, then run it again with `--execute`. It writes a backup under `.data/backups`, which `--restore <file>` can put back (also a dry run until `--execute` is added).
4. `yarn deploy:public-api:prod`. Check `/api/health`, a product list with a second page, a Thai search, a multi-word search, one sold product's detail page, and `/api/search?q=<common brand>&limit=60`.
5. Deploy the RBC-Store storefront.
6. `yarn deploy:storage:prod`. It is independent of the other steps and can run at any time.

The backfill comes before the API because the new search cannot find a product that has no `search_keywords`.

### Which search production runs now is unverified

Check it before step 3, because it decides whether the backfill is visible to customers before step 4:

- **The version on `main` (689fbd8):** search is a case-sensitive match on the start of the product name and never reads `search_keywords`. The backfill cannot affect it.
- **An earlier keyword search:** RBC-Store commit 4ebb331 (30 May 2026) says the live search already ignored letter case and matched several fields, which `main` does not do. That search reads `search_keywords`, so between steps 3 and 4 it can miss some words inside Thai phrases, such as `ฟิล์ม` in `กล้องฟิล์ม`. Run step 4 straight after step 3.

To tell them apart, search the live site for a brand in lower case that starts a product name in upper case, for example `canon`. No results for a brand that is in stock points to `main`.

### After the release

- Until a product is rebuilt, the new API still finds it by its older keywords. When a Thai query with vowel or tone marks does not fill the page, this costs up to 10 more count queries and 400 more product reads for one uncached search. Results are cached for 10 seconds. With `limit=60` a page is full less often, so this happens more than with `20`.
- This extra lookup can be removed in a later release, once the backfill is confirmed complete on production.

### Rollback

- The storefront and the API can be rolled back separately, in either order. An older API reduces `limit=60` to `20`, which gives the storefront its earlier search results.
- To roll back the API, redeploy the previous version. Cursors issued by the newer version still work there, except those issued at a product with a text `condition`, which return `400`; reloading the list fixes that.
- If the previous API turns out to be the earlier keyword search, also restore the keywords from the step 3 backup with `--restore <file>`, or some Thai searches will miss products.

## Non-goals for Phase 8

The Phase 8 public API does not include:

- checkout or cart APIs
- search engine integration
- public order creation
- analytics ingestion
- direct browser access to private Firestore collections
