export type Id = string;
export type Money = number; // always Number.isSafeInteger, whole rubles

export type BusinessStage = 'kiosk' | 'shop' | 'supermarket' | 'chain';
export type StoreFormat = 'kiosk' | 'grocery' | 'supermarket';
export type OperationStatus = 'posted' | 'rejected';
export type OperationSource = 'player' | 'automation' | 'simulation' | 'system';

export type OperationType =
  | 'supply' | 'sale' | 'withdrawal' | 'expense' | 'player_deposit';

export type RejectionReason =
  | 'insufficient_funds'
  | 'insufficient_stock'
  | 'insufficient_player_funds';

export interface OperationMetaMap {
  supply: { auto?: boolean; ruleId?: Id };
  sale: { unmet?: Array<{ productId: Id; qty: number }> };
  withdrawal: { amount: Money };
  expense: { amount: Money };
  player_deposit: { amount: Money };
}
export type OperationMeta = OperationMetaMap[OperationType];

export interface Product {
  id: Id;
  name: string;
  category: string;
  icon: string;
  baseDailyDemand: number;
  availableFromStage: BusinessStage;
  isActive: boolean;
}

export interface Store {
  id: Id;
  name: string;
  format: StoreFormat;
  status: 'active' | 'closed';
  createdAt: string;
  openingCash: Money;
  cashBalance: Money;
  dailyCustomerBase: number;
  dailyOperatingCost: Money;
}

export interface StoreProduct {
  id: Id;
  storeId: Id;
  productId: Id;
  initialStockQty: number;
  stockQty: number;
  initialInventoryValue: Money;
  inventoryValue: Money;
  salePrice: Money;
  supplierUnitCost: Money;
  updatedAt: string;
}

export interface OperationItem {
  productId: Id;
  productNameSnapshot: string;
  quantity: number;
  requestedQuantity?: number;
  unitPrice?: Money;
  unitCost?: Money;
  lineRevenue?: Money;
  lineCost?: Money;
  lineProfit?: Money;
}

export interface StockChange {
  productId: Id;
  quantityBefore: number;
  quantityDelta: number;
  quantityAfter: number;
  inventoryValueBefore: Money;
  inventoryValueAfter: Money;
}

export interface Operation {
  id: Id;
  sequence: number;
  createdAt: string;
  gameDay: number;
  storeId: Id;
  type: OperationType;
  status: OperationStatus;
  source: OperationSource;
  items: OperationItem[];
  stockChanges: StockChange[];
  cashBefore: Money;
  cashDelta: Money;
  cashAfter: Money;
  amount: Money;
  revenue: Money;
  cogs: Money;
  grossProfit: Money;
  expenseCategory?: 'rent' | 'expansion';
  ownerWalletDelta?: Money;
  rejectionReason?: RejectionReason;
  meta?: OperationMeta;
  note?: string;
}

export interface PlayerWallet {
  initialBalance: Money;
  currentBalance: Money;
  totalWithdrawn: Money;
  totalDeposited: Money;
}

export interface GameState {
  day: number;
  stores: Store[];
  products: Product[];
  storeProducts: StoreProduct[];
  operations: Operation[];
  playerWallet: PlayerWallet;
  nextSequence: number;
}