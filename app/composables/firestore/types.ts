import type { DocumentData, QueryDocumentSnapshot } from "firebase/firestore";

// สถานะสินค้าอิงจาก AGENTS.md / firestore.spec.md
// - ACTIVE: พร้อมขาย
// - RESERVED: จองแล้ว (is_sellable=false) แต่ยังยืนยันการขายให้ผู้จองได้
// - SOLD: ขายแล้ว และต้องผูกกับ orders/{orderId}
export type ProductStatus = "ACTIVE" | "RESERVED" | "SOLD";

// สถานะออเดอร์สำหรับวงจรการขาย
export type OrderStatus = "CONFIRMED" | "CANCELLED";

// ข้อมูลขั้นต่ำที่ต้องใช้สร้างสินค้าใน backoffice
// ฟิลด์หลัก map ตรงกับ schema ของ products/{productId} ตาม docs/firestore.spec.md
export type ProductInput = {
  id?: string;
  name: string;
  slug: string;
  category_id: string;
  category_name: string;
  brand_id: string;
  brand_name: string;
  seo_title?: string;
  seo_description?: string;
  seo_image?: string;
  tiktok_url?: string;
  cost_price: number;
  sell_price: number;
  condition?: number | string;
  shutter?: string | null;
  defect_detail?: string;
  free_gift_detail?: string;
  cover_image?: string;
  images?: string[];
  cover_file?: File | null;
  image_files?: File[];
  /** ลำดับรูปตอนแก้ไข: URL ของรูปเดิม หรือ null = ไฟล์ถัดไปใน image_files ไม่ถูกเก็บลงฐานข้อมูล */
  image_order?: (string | null)[];
  show?: boolean;
  status?: ProductStatus;
};

export type ProductRecord = ProductInput & {
  id: string;
  sku?: string;
  sku_seq?: number;
  is_sellable?: boolean;
  is_deleted?: boolean;
  deleted_at?: unknown;
  last_status_before_sold?: ProductStatus | null;
  sold_at?: unknown;
  sold_price?: number | null;
  sold_channel?: string | null;
  sold_ref?: string | null;
  // Set only while RESERVED, and only when customer details were entered.
  reservation_id?: string | null;
  search_text?: string;
  search_keywords?: string[];
  created_at?: unknown;
  updated_at?: unknown;
};

// reservations/{id}: owner only. Never copy these fields to products or orders.
export type ReservationInput = {
  customer_name?: string | null;
  customer_phone?: string | null;
  deposit_amount?: number | string | null; // a note, never part of sales figures
  due_date?: string | null; // YYYY-MM-DD, the shop's local day
  note?: string | null;
};

export type ReservationRecord = {
  id: string;
  product_id: string;
  customer_name: string | null;
  customer_phone: string | null;
  deposit_amount: number | null;
  due_date: string | null;
  note: string | null;
  created_at?: unknown; // when details were entered, not when the product was reserved
  updated_at?: unknown;
};

export type ReservationCleanup = "none" | "done" | "failed";

export type CategoryRecord = {
  id: string;
  name: string;
  slug?: string;
  image_url?: string | null;
  seo_title?: string;
  seo_description?: string;
  seo_image?: string | null;
  is_active?: boolean;
  order?: number;
  created_at?: unknown;
  updated_at?: unknown;
};

export type SiteBannerRecord = {
  id: string;
  image_url: string;
  order: number;
  active: boolean;
};

export type SiteCreditRecord = {
  id: string;
  image_url: string;
  order: number;
};

export type SiteSettingsRecord = {
  id: string;
  banner_auto_slide_sec: number;
  banners: SiteBannerRecord[];
  credits: SiteCreditRecord[];
  updated_at?: unknown;
};

export type BrandRecord = {
  id: string;
  name: string;
  slug?: string;
  image_url?: string | null;
  seo_title?: string;
  seo_description?: string;
  seo_image?: string | null;
  is_active?: boolean;
  order?: number;
  created_at?: unknown;
  updated_at?: unknown;
};

export type CategoryBrandRecord = {
  id: string;
  category_id: string;
  category_name?: string;
  category_slug?: string;
  brand_id: string;
  brand_name?: string;
  brand_image_url?: string | null;
  is_active?: boolean;
  order?: number;
  created_at?: unknown;
  updated_at?: unknown;
};

// bank_accounts/{id}: owner only. Keep the codes in step with isValidBankAccount() in firestore.rules.
export type BankCode =
  | "KBANK" | "SCB" | "BBL" | "KTB" | "BAY" | "TTB" | "GSB" | "BAAC"
  | "GHB" | "UOB" | "CIMBT" | "KKP" | "TISCO" | "LHB" | "CLICX" | "OTHER";
export type AccountHolderType = "PERSONAL" | "COMPANY";

export type BankAccountInput = {
  bank: BankCode; // cannot change after the account is created
  name: string;
  last4: string | null; // never the full account number
  holder_name: string;
  holder_type: AccountHolderType; // cannot change after the account is created
  is_active: boolean;
  order: number;
};
export type BankAccountPatch = Partial<Omit<BankAccountInput, "bank" | "holder_type">>;
export type BankAccountRecord = BankAccountInput & { id: string; created_at?: unknown; updated_at?: unknown };

export type PaymentMethod = "TRANSFER" | "CREDIT_CARD" | "COD" | "CASH";
/** The customer pays the card issuer in instalments; the shop still receives one amount. */
export type InstallmentMonths = 3 | 6 | 10;
export type PaymentAccountSnapshot = Pick<BankAccountInput, "bank" | "name" | "last4" | "holder_name" | "holder_type">;

export type OrderPayment = {
  id: string; // unique within the order
  method: PaymentMethod;
  amount: number; // baht before the fee
  fee: number; // baht kept by the bank or courier before the money arrives, 0 = none entered
  account_id: string | null; // null = cash, or not specified
  account: PaymentAccountSnapshot | null; // null exactly when account_id is null
  received_date: string | null; // YYYY-MM-DD, the shop's local day; null = not received yet
  bank_deposit_id: string | null; // same value = arrived as one bank credit; not a reservation deposit
  // Storage path of the customer's slip, never a download URL: that link would work without login.
  slip_path: string | null;
  extra_cost?: number; // baht the shop pays itself (postage, fuel); any method; never changes the money that arrives; left out when 0
  installment_months?: InstallmentMonths; // CREDIT_CARD only; left out when the customer does not pay in instalments
};
export type OrderPaymentInput = Omit<OrderPayment, "bank_deposit_id" | "slip_path"> & {
  /** true = this payment did not arrive with the rest of its bank deposit. Never stored. */
  leaves_deposit?: boolean;
};

/** Written together or not at all. An order without them has no payment details recorded. */
export type OrderPaymentFields = {
  payments: OrderPayment[];
  payment_months: string[]; // distinct YYYY-MM of received payments, for queries
  has_pending_payment: boolean;
  payments_rev: number; // starts at 1; compared before every edit
};

export type SaveOrderPaymentsInput = {
  orderId: string;
  expectedRev: number; // order.payments_rev ?? 0 as shown to the user
  payments: OrderPaymentInput[];
  previous: OrderPayment[]; // order.payments ?? [] as shown to the user; only used to recognise a save that already went through
};

export type SavePaymentSlipsInput = {
  orderId: string;
  expectedRev: number;
  /** file = add or replace, null = remove */
  slips: {
    paymentId: string;
    file: File | null;
    /** Ends up in the stored file name, so that a save with a lost answer can be recognised. */
    uploadKey?: string;
  }[];
};

export type DeleteCancelledSlipInput = {
  orderId: string;
  paymentId: string;
  path: string; // the slip the owner saw
};

export type ConfirmBankDepositInput = {
  bankDepositId: string; // create once per dialog, so that a retry is recognised
  accountId: string;
  account: PaymentAccountSnapshot;
  receivedDate: string;
  totalFee: number;
  /** Baht the shop paid itself for these payments together. Left out = keep what each payment has. */
  totalExtraCost?: number;
  /** To correct a saved deposit, send every member whose sale is still confirmed. */
  targets: { orderId: string; expectedRev: number; paymentIds: string[] }[];
};

export type PaymentOrdersResult = { items: OrderRecord[]; truncated: boolean };

// payload สำหรับยืนยันการขาย
export type ConfirmSaleInput = {
  productId: string;
  sold_price: number;
  sold_channel: string;
  sold_at?: Date;
  /** Becomes the order id. Create once per dialog, so that a retry is recognised. */
  idempotencyKey?: string;
  /** Left out = the order is written without any payment field. */
  payments?: OrderPaymentInput[];
};

export type OrderRecord = Partial<OrderPaymentFields> & {
  id: string;
  status: OrderStatus;
  product_id: string;
  previous_product_status?: ProductStatus;
  category_id?: string;
  brand_id?: string;
  brand_name?: string;
  sold_channel?: string;
  sold_price?: number;
  sold_yyyymm?: string;
  cost_price_at_sale?: number;
  profit?: number;
  sold_at?: unknown;
  created_at?: unknown;
  updated_at?: unknown;
  product_snapshot?: {
    sku?: string;
    name?: string;
    slug?: string;
    cover_image?: string;
    category_name?: string;
    brand_name?: string;
  };
};

export type StatsLedgerType = "SALE_APPLIED" | "SALE_REVERTED";

export type StatsLedgerRecord = {
  id: string;
  type: StatsLedgerType;
  ref_id: string;
  entity_type: "order";
  entity_id: string;
  operation_key: string;
  product_id?: string;
  created_at?: unknown;
};

export type DashboardStatsRecord = {
  id: string;
  total_products: number | null;
  active_products: number | null;
  reserved_products: number | null;
  sold_products: number | null;
  visible_products: number | null;
  total_sales_count: number;
  total_sales_amount: number;
  total_cost_amount: number;
  total_profit_amount: number;
  updated_at?: unknown;
  period?: DashboardPeriodInput | { kind: "none" | "month" | "range"; month?: string; fromMonth?: string; toMonth?: string };
};

export type DashboardBrandStatsRecord = {
  id: string;
  brand_id: string;
  brand_name: string;
  sales_count: number;
  sales_amount: number;
  cost_amount: number;
  profit_amount: number;
  updated_at?: unknown;
  period?: DashboardPeriodInput | { kind: "none" | "month" | "range"; month?: string; fromMonth?: string; toMonth?: string };
};

export type PageCursor = QueryDocumentSnapshot<DocumentData, DocumentData> | null | undefined;

export type PageResult<T> = {
  items: T[];
  nextCursor: PageCursor;
  hasMore: boolean;
};

export type ProductsPageInput = {
  pageSize?: number;
  cursor?: PageCursor;
  categoryId?: string;
  brandId?: string;
  status?: ProductStatus;
  excludeSold?: boolean;
  show?: boolean;
  includeDeleted?: boolean;
};

export type CategoriesPageInput = {
  pageSize?: number;
  cursor?: PageCursor;
  isActive?: boolean;
};

export type SubcategoriesPageInput = {
  pageSize?: number;
  cursor?: PageCursor;
  isActive?: boolean;
};

export type ReportPageInput = {
  pageSize?: number;
  cursor?: PageCursor;
  month?: string; // YYYY-MM
  fromMonth?: string; // YYYY-MM
  toMonth?: string; // YYYY-MM
  status?: OrderStatus;
  brandId?: string;
  soldChannel?: string;
  // Newest first. Drops orders that have no sold_at, so never use it for totals or CSV.
  orderBySoldAt?: boolean;
};

export type DashboardPeriodInput = {
  month?: string; // YYYY-MM
  fromMonth?: string; // YYYY-MM
  toMonth?: string; // YYYY-MM
  maxOrders?: number;
};

export type DashboardBrandStatsInput = DashboardPeriodInput & {
  count?: number;
};
