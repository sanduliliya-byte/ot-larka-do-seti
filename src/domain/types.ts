// Доменные типы игры. Corresponds to SPEC.md section 4.
// Money is always an integer number of whole rubles (Number.isSafeInteger).

export type Id = string;
export type Money = number;

export type BusinessStage = 'kiosk' | 'shop' | 'supermarket' | 'chain';
export type StoreFormat = 'kiosk' | 'grocery' | 'supermarket';
export type StoreStatus = 'active' | 'closed';
export type OperationStatus = 'posted' | 'rejected';
export type OperationSource = 'player' | 'automation' | 'simulation' | 'system';

/**
 * Who walks in. The mix is not decoration: a child asks for things a grown-up does
 * not, a drunk one reaches for the alcohol shelf, and a shopkeeper who sells a child
 * a cigarette gets fined. See `CUSTOMER_MIX` in schema.ts.
 */
export type CustomerKind = 'man' | 'woman' | 'child' | 'senior' | 'homeless' | 'drunk';

/**
 * How one visit ended, for the face floating over the shopper in the scene.
 *
 *   walked  — came in, wanted nothing (or the shelves were already cleared)
 *   empty   — wanted to buy, but the shelves had none of it: sad
 *   partial — bought something, but not everything on the list: neutral
 *   served  — got the whole basket: happy
 */
export type CustomerOutcome = 'walked' | 'empty' | 'partial' | 'served';

/** One visit of one hour: who came and how it ended. */
export interface CustomerVisit {
  kind: CustomerKind;
  outcome: CustomerOutcome;
}

/** Paid staff, hireable from the shop stage up. A kiosk is run by its owner alone. */
export type StaffRole = 'seller' | 'buyer';

export type OperationType =
  | 'supply'
  | 'sale'
  | 'theft'
  | 'withdrawal'
  | 'expense'
  | 'player_deposit'
  | 'cash_transfer_out'
  | 'cash_transfer_in'
  | 'stage_upgrade'
  | 'opening';

export type RejectionReason =
  | 'insufficient_funds'
  | 'insufficient_stock'
  | 'rent_unpaid'
  | 'insufficient_player_funds';

export type ExpenseCategory =
  | 'rent'
  | 'utilities'
  | 'wages'
  | 'marketing'
  | 'maintenance'
  | 'fine'
  /** Paid on top of the supplier price because the buyer was careless. */
  | 'overpay'
  | 'other'
  | 'expansion';

/** Typed per-type operation metadata. `meta` must match `Operation.type`. */
export interface OperationMetaMap {
  supply: { auto?: boolean; ruleId?: Id };
  sale: {
    unmet?: Array<{ productId: Id; requested: number; sold: number }>;
    customers?: number;
    /** True when this sale was a stock dump back to the supplier. */
    liquidation?: boolean;
  };
  withdrawal: { amount: Money };
  /**
   * `fine` is set when the charge is a penalty rather than a running cost, and
   * `staff` names the role whose wage was paid. Both are optional: most expenses
   * are rent and utilities.
   */
  expense: { amount: Money; fine?: 'underage_sale'; staff?: StaffRole };
  theft: {
    /** Cost of the goods walked out, at book value. */
    lostValue: Money;
    units: number;
    /** Theft rate that applied before the guard reduction. */
    baseRate: number;
    /** Share removed by the guard, 0 when none is hired. */
    preventedRate: number;
    /** Set when the goods walked out with a member of staff instead of a visitor. */
    staff?: StaffRole;
  };
  player_deposit: { amount: Money };
  cash_transfer_out: { amount: Money };
  cash_transfer_in: { amount: Money };
  stage_upgrade: { fromStage: BusinessStage; toStage: BusinessStage; cost: Money };
  opening: { newStoreId: Id; cost: Money; format: StoreFormat; openingCapital: Money };
}
export type OperationMeta = OperationMetaMap[OperationType];

export interface Product {
  id: Id;
  name: string;
  category: string;
  description?: string;

  /** Expected units sold per day at stage `kiosk` with demandFactor = 1.0. */
  baseDailyDemand: number;
  availableFromStage: BusinessStage;
  /** Alcohol or tobacco: only stocked when the run was started as 18+. */
  adult: boolean;
  isActive: boolean;
}

export interface Store {
  id: Id;
  name: string;
  format: StoreFormat;
  status: StoreStatus;
  createdAt: string;
  /** Immutable. 30 000 for the starting kiosk, 0 for branches. */
  openingCash: Money;
  cashBalance: Money;
  /** Derived from stage demand; drives the visual scene, see demand.ts. */
  dailyCustomerBase: number;
  /** Rent charged per completed day, paid first. */
  dailyRent: Money;
  /** Base electricity for the stage; the per-unit part is computed from stock. */
  electricityBase: Money;
  /** Extra electricity per unit on the shelf. */
  electricityPerUnit: number;
  /** Guard hired for this store: wage per day, cuts the theft share. */
  hasSecurity: boolean;
  /**
   * Customer mood, 0..100. Empty shelves drain it and a drained shop sees fewer
   * visitors; clean days slowly restore it. See REPUTATION in schema.ts.
   */
  reputation: number;
  /**
   * Set while the shop is shut by a fine. The store reopens when the game day
   * passes this number. Undefined for a rent suspension, which has no fixed term.
   */
  closedUntilDay?: number;
  /** Paid staff; a kiosk cannot hire anyone. */
  staff: StoreStaff;
}

/**
 * Hiring band. A cheaper candidate is cheaper per day and, being cheaper, is also
 * less careful: the rating they arrive with is lower, and the rating is what
 * decides how often they check a child's age, how much they pocket, and how much
 * they overpay a supplier for.
 */
export type StaffTier = 'cheap' | 'normal' | 'top';

/**
 * A hired person. `null` in `StoreStaff` means the seat is empty. The wage is not
 * stored: it is the current stage rate times the band factor, so moving up a stage
 * raises everyone's pay without having to re-hire anybody.
 */
export interface StaffMember {
  /** Honesty and skill, 1..10 stars, drawn from the hired tier on the hire day. */
  rating: number;
  tier: StaffTier;
  hiredOnDay: number;
}

export interface StoreStaff {
  seller: StaffMember | null;
  buyer: StaffMember | null;
}

export interface StoreProduct {
  id: Id;
  storeId: Id;
  productId: Id;
  /** Immutable, used for reconciliation. 0 in the first version. */
  initialStockQty: number;
  stockQty: number;
  /** Immutable, used for reconciliation. */
  initialInventoryValue: Money;
  /** Book value of the whole remaining stock of this product. */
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
  expenseCategory?: ExpenseCategory;
  ownerWalletDelta?: Money;
  relatedOperationId?: Id;
  transferId?: Id;
  batchId?: Id;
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

export interface AutomationRule {
  id: Id;
  storeId: Id;
  productId: Id;
  enabled: boolean;
  triggerBelowOrEqualQty: number;
  targetStockQty: number;
  maxOrderQty?: Money;
  cooldownDays: number;
  lastTriggeredGameDay?: number;
  createdAt: string;
}

export type AutomationEventStatus = 'ordered' | 'rejected' | 'skipped';

export interface AutomationEvent {
  id: Id;
  ruleId: Id;
  storeId: Id;
  productId: Id;
  gameDay: number;
  createdAt: string;
  status: AutomationEventStatus;
  stockBeforeQty: number;
  stockAfterQty: number;
  orderedQty: number;
  amount: Money;
  operationId?: Id;
  message: string;
}

export interface DemandModel {
  id: Id;
  storeId: Id;
  productId: Id;
  algorithmVersion: 1;
  windowDays: number;
  sampleDays: number;
  /** Expected daily demand for this store at its current stage. */
  baselineDailyDemand: number;
  averageRequestedDemand: number;
  /** 0.5 – 1.8. Affects future demand only. */
  demandFactor: number;
  lastUpdatedGameDay?: number;
  isEnabled: boolean;
  updatedAt: string;
}

export interface DemandRecord {
  id: Id;
  storeId: Id;
  productId: Id;
  gameDay: number;
  requestedQty: number;
  fulfilledQty: number;
  lostQty: number;
}

export interface GameMeta {
  id: 'main';
  schemaVersion: number;
  currentGameDay: number;
  /** Hour within the current day, 0..23. A day ends when this reaches 24. */
  currentHour: number;
  stage: BusinessStage;
  playerWallet: PlayerWallet;
  simulationSeed: number;
  createdAt: string;
  updatedAt: string;
  /**
   * The player declared they are 18 or older, so alcohol and tobacco enter the
   * assortment. Chosen once, at the start of the run, and never revisited.
   */
  adultContent: boolean;
  /** Net worth frozen when the run started; kept for the finish summary. */
  goalStartNetWorth: Money;
  /**
   * How many days a shop stays shut after selling alcohol or tobacco to a child.
   * Copied from the settings when the run starts and whenever they change.
   */
  underageCloseDays: number;
  /**
   * How many people walk past the door per unit of demand. A player-facing knob,
   * copied from the settings the same way `underageCloseDays` is; it lives in the
   * save so a loaded run keeps the crowd size the player chose.
   */
  footfallScale: number;
  /** Set once, when the goal is met. The game keeps running after that. */
  goalResult?: SeasonResult;
}

export type SeasonOutcome = 'win' | 'loss';

export interface SeasonResult {
  judgedOnDay: number;
  outcome: SeasonOutcome;
  startNetWorth: Money;
  endNetWorth: Money;
  message: string;
}

export interface GameState {
  meta: GameMeta;
  stores: Store[];
  products: Product[];
  storeProducts: StoreProduct[];
  operations: Operation[];
  automationRules: AutomationRule[];
  automationEvents: AutomationEvent[];
  demandModels: DemandModel[];
  demandRecords: DemandRecord[];
  nextSequence: number;
}