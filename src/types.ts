export type UserRole = 'admin' | 'manager' | 'cashier' | 'warehouse';

export interface User {
  id: number;
  organization_id?: number;
  store_id: number;
  activeStoreId: number;
  full_name: string;
  email: string;
  role: UserRole;
  permissions: string[];
  plan?: SubscriptionPlan;
  onboarding_completed?: number;
  is_active?: number;
  created_at?: string;
}

export interface Store {
  id: number;
  organization_id?: number;
  name: string;
  code: string;
  address: string;
  phone: string;
  currency: string;
}

export interface Category {
  id: number;
  store_id: number;
  name: string;
  parent_id: number | null;
  description: string;
}

export interface Unit {
  id: number;
  store_id: number;
  name: string;
  symbol: string;
  conversion_to_kg: number | null;
  is_custom: number;
}

export interface ProductPackaging {
  id?: number;
  product_id?: number;
  label: string;
  unit_type: string;
  weight_kg: number;
  sale_price: number;
  purchase_price: number;
}

export interface Product {
  id: number;
  store_id: number;
  name: string;
  sku: string;
  category_id: number | null;
  category_name?: string;
  description: string;
  image_url: string;
  variety: string;
  base_unit: string;
  default_packaging: string;
  kg_per_carton: number;
  purchase_price_kg: number;
  sale_price_kg: number;
  sale_price_carton: number;
  stock_kg: number;
  alert_threshold_kg: number;
  status: 'active' | 'archived';
  is_demo: number;
  packagings: ProductPackaging[];
}

export interface StockMovement {
  id: number;
  store_id: number;
  movement_date: string;
  product_id: number;
  product_name?: string;
  product_sku?: string;
  category_name?: string;
  movement_type: 'entry' | 'exit' | 'sale' | 'return' | 'loss' | 'damaged' | 'correction' | 'inventory';
  quantity_input: number;
  unit_label: string;
  quantity_kg: number;
  signed_kg: number;
  unit_cost_kg: number;
  unit_price_kg: number;
  total_cost: number;
  total_revenue: number;
  stock_before_kg: number;
  stock_after_kg: number;
  physical_stock_kg: number | null;
  variance_kg: number | null;
  motif: string;
  reference_id: string;
  user_id: number | null;
  user_name: string;
  is_demo: number;
}

export interface Supplier {
  id: number;
  name: string;
  phone: string;
  email: string;
  notes: string;
  orders_count?: number;
  total_ordered_amount?: number;
  total_paid?: number;
  balance_due?: number;
  total_kg_ordered?: number;
  total_kg_received?: number;
  last_order_date?: string | null;
}

export interface SupplierPayment {
  id: number;
  supplier_id: number;
  supplier_name?: string;
  order_id?: number | null;
  payment_date: string;
  amount: number;
  payment_method: string;
  notes: string;
  user_name: string;
}

export interface OrderItem {
  id: number;
  order_id: number;
  product_id: number;
  product_name: string;
  packaging_label: string;
  cartons_ordered: number;
  kg_per_carton: number;
  extra_kg: number;
  sachets_qty: number;
  total_kg_ordered: number;
  purchase_price_carton: number;
  purchase_cost_kg: number;
  sale_price_kg: number;
  sale_price_carton: number;
  line_total: number;
  qty_kg_received: number;
  variance_kg: number;
}

export interface Order {
  id: number;
  order_number: string;
  supplier_id: number | null;
  supplier_name: string;
  order_date: string;
  expected_date: string;
  received_date: string;
  status: 'pending' | 'partial' | 'received' | 'cancelled';
  total_amount: number;
  paid_amount?: number;
  balance_due?: number;
  payment_status?: 'paid' | 'partial' | 'credit';
  notes: string;
  is_demo: number;
  items: OrderItem[];
}

export interface SaleItem {
  id: number;
  sale_id: number;
  product_id: number;
  product_name: string;
  quantity_input: number;
  unit_label: string;
  quantity_kg: number;
  unit_price_sold: number;
  unit_cost_kg: number;
  line_total: number;
  line_cost: number;
  line_profit: number;
}

export interface Sale {
  id: number;
  receipt_number: string;
  sale_date: string;
  customer_id: number | null;
  customer_name: string;
  payment_method: string;
  subtotal: number;
  discount_amount: number;
  total_amount: number;
  paid_amount: number;
  balance_due: number;
  payment_status: 'paid' | 'partial' | 'credit';
  notes: string;
  user_name: string;
  is_demo: number;
  invoice_token?: string;
  queuedOffline?: boolean;
  items: SaleItem[];
}

export interface PublicInvoiceData {
  store: {
    name: string;
    address: string;
    phone: string;
    currency: string;
  };
  invoice: {
    receipt_number: string;
    sale_date: string;
    customer_name: string;
    payment_method: string;
    subtotal: number;
    discount_amount: number;
    total_amount: number;
    paid_amount: number;
    balance_due: number;
    payment_status: 'paid' | 'partial' | 'credit';
    notes: string;
    cashier_name: string;
  };
  items: {
    id: number;
    product_name: string;
    quantity_input: number;
    unit_label: string;
    quantity_kg: number;
    unit_price_sold: number;
    line_total: number;
  }[];
}

export interface Customer {
  id: number;
  name: string;
  phone: string;
  email: string;
  address: string;
  credit_limit: number;
  discount_percent: number;
  loyalty_tier: string;
  notes: string;
  total_purchases: number;
  paid_on_sales: number;
  balance_due: number;
  credit_sales_count?: number;
  sales_count?: number;
  is_demo: number;
}

export interface CustomerPayment {
  id: number;
  customer_id: number;
  customer_name?: string;
  payment_date: string;
  amount: number;
  payment_method: string;
  notes: string;
  user_name: string;
}

export interface CashVariance {
  id: number;
  variance_date: string;
  expected_revenue: number;
  collected_amount: number;
  variance_amount: number;
  motif: string;
  resolution_status: 'open' | 'resolved' | 'justified';
  correction_notes: string;
  user_name: string;
  is_demo: number;
}

export interface ExpenseCategory {
  id: number;
  name: string;
  description: string;
}

export interface Expense {
  id: number;
  expense_date: string;
  category_id: number | null;
  category_name: string;
  label: string;
  amount: number;
  comment: string;
  user_name: string;
  is_demo: number;
}

export interface DashboardData {
  kpis: {
    totalRevenue: number;
    todayRevenue: number;
    monthRevenue: number;
    totalCollected: number;
    totalCogs: number;
    grossMargin: number;
    totalExpenses: number;
    monthExpenses: number;
    netProfit: number;
    stockValue: number;
    totalStockKg: number;
    outOfStockCount: number;
    lowStockCount: number;
    productCount: number;
    pendingOrdersCount: number;
    totalStockVarianceKg: number;
    totalCashVariance: number;
    totalLossesKg: number;
    totalLossesValue: number;
    customerReceivables: number;
  };
  lowStockProducts: {
    id: number;
    name: string;
    sku: string;
    stock_kg: number;
    alert_threshold_kg: number;
    kg_per_carton: number;
    sale_price_kg: number;
    category_name: string | null;
  }[];
  recentMovements: StockMovement[];
  dailySeries: { day: string; revenue: number; profit: number; expenses: number }[];
}

export type SubscriptionPlan = 'decouverte' | 'croissance' | 'entreprise';
export type BillingCycle = 'monthly' | 'annual';
export type PaymentChannel =
  | 'feexpay'
  | 'stripe'
  | 'mtn_momo'
  | 'moov_money'
  | 'celtiis_cash'
  | 'bank_transfer'
  | 'manual';
export type SubscriptionPaymentStatus = 'pending_validation' | 'paid' | 'rejected' | 'cancelled';

export interface SubscriptionPayment {
  id: number;
  organization_id: number;
  organization_name?: string;
  owner_email?: string | null;
  plan: SubscriptionPlan;
  billing_cycle: BillingCycle;
  amount: number;
  currency: string;
  payment_channel: PaymentChannel | string;
  provider_reference: string;
  status: SubscriptionPaymentStatus;
  notes: string;
  period_start: string;
  period_end: string;
  created_by_name: string;
  validated_by: string;
  created_at: string;
  validated_at: string;
}

export interface BillingGatewayInfo {
  id: PaymentChannel;
  label: string;
  region: string;
  mode: 'ready_for_api' | 'sandbox_api' | 'live_api';
  liveAutomated: boolean;
  description: string;
}

export interface BillingSubscriptionInfo {
  organization: {
    id: number;
    name: string;
    plan: SubscriptionPlan;
    status: 'active' | 'suspended';
    billing_cycle: BillingCycle;
    plan_expires_at: string;
    onboarding_completed: number;
    business_type: string;
  };
  limits: {
    maxStores: number | null;
    maxProducts: number | null;
    maxUsers: number | null;
  };
  usage: {
    storesCount: number;
    activeProductsCount: number;
    usersCount: number;
  };
  pricing: Record<SubscriptionPlan, { label: string; monthly: number; annual: number; currency: string }>;
  gateways: BillingGatewayInfo[];
  feexpay?: { configured: boolean; mode: 'sandbox' | 'live' };
  stripe?: { configured: boolean; mode: 'sandbox' | 'live'; currency: string };
  payments: SubscriptionPayment[];
}

export interface OrganizationSummary {
  id: number;
  name: string;
  plan: SubscriptionPlan;
  status: 'active' | 'suspended';
  billing_cycle?: BillingCycle;
  plan_expires_at?: string;
  business_type?: string;
  created_at: string;
  stores_count: number;
  users_count: number;
  products_count: number;
  sales_count: number;
  revenue_total?: number;
  owner_name: string | null;
  owner_email: string | null;
  owner_phone?: string | null;
  last_activity: string | null;
}

export interface OrganizationDetail {
  organization: OrganizationSummary;
  stores: {
    id: number;
    name: string;
    code: string;
    address: string;
    phone: string;
    currency: string;
    created_at: string;
  }[];
  users: {
    id: number;
    store_id: number;
    full_name: string;
    email: string;
    role: UserRole;
    is_active: number;
    created_at: string;
  }[];
  payments: SubscriptionPayment[];
  recentLogs: {
    id: number;
    user_name: string;
    action: string;
    entity_type: string;
    details: string;
    created_at: string;
  }[];
}

export interface ContactLead {
  id: number;
  full_name: string;
  business_name: string;
  email: string;
  phone: string;
  message: string;
  status: 'new' | 'read' | 'replied';
  created_at: string;
}

export interface SuperAdminOverview {
  stats: {
    totalOrgs: number;
    activeOrgs: number;
    suspendedOrgs: number;
    totalStores: number;
    totalUsers: number;
    totalProducts: number;
    totalSales: number;
    unreadLeads: number;
    paidOrgs: number;
    pendingPaymentRequests: number;
    verifiedBillingRevenue: number;
  };
  feexpay?: { configured: boolean; mode: 'sandbox' | 'live' };
  stripe?: { configured: boolean; mode: 'sandbox' | 'live'; currency: string };
  organizations: OrganizationSummary[];
  messages: ContactLead[];
  subscriptionPayments: SubscriptionPayment[];
}


