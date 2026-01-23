
// Categories that are direct-sale items (have their own inventory)
export const DIRECT_SALE_CATEGORIES = [
  'Drink',
  'Drinks',
  'Water',
  'Snack',
  'Dessert',
  'Beverage',
  'Packed',
];

// Valid order status values
export const ORDER_STATUSES = [
  'PENDING',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
];

// Size configurations by category
export const SIZE_CONFIG = {
  Pizza: ['Small', 'Medium', 'Large', 'Extra Large'],
  Pasta: ['Regular', 'Large'],
  Burgers: ['Single', 'Double'],
  Drinks: ['Small', 'Medium', 'Large'],
};

// User roles
export const USER_ROLES = {
  USER: 'USER',
  ADMIN: 'ADMIN',
};
