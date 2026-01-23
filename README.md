# Grill-X Backend

The **Grill-X Backend** is a robust Node.js server powering the real-time order and inventory management system. It uses **Express** for RESTful APIs, **Prisma** for database management with PostgreSQL, and **Socket.io** for real-time bidirectional communication.

## Features

- **Real-Time Order System**: Instant order placement and status updates via Socket.io.
- **Recipe & Ingredient System**: Manages raw material usage (grams, kg, pcs) for precise inventory control.
- **Inventory Tracking**: Strict separation: Direct-sale items (Drinks) use `Inventory` model; Prepared items (Burgers) use `Ingredient` model via recipes.
- **Authentication**: Secure JWT-based authentication for Users and Admins.
- **Database**: PostgreSQL managed via Prisma ORM.
- **Scalable Architecture**: organized into controllers, services, and routes.

## Project Structure

```
xgrill-backend/
├── prisma/             # Database schema and migrations
├── src/
│   ├── config/         # App configuration (DB, CORS, etc.)
│   ├── controllers/    # Request handlers
│   ├── middlewares/    # Auth and error handling middlewares
│   ├── routes/         # API route definitions
│   ├── socket/         # Socket.io event handlers
│   └── index.js        # Server entry point
└── package.json
```

## Getting Started

### Prerequisites

- Node.js (v16+)
- PostgreSQL Database
- npm or yarn

### Installation

1.  Clone the repository and install dependencies:

    ```bash
    npm install
    ```

2.  Set up environment variables in `.env`:

    ```env
    DATABASE_URL="postgresql://user:password@localhost:5432/grillx"
    JWT_SECRET="your_jwt_secret"
    PORT=5000
    ```

3.  Run Database Migrations:

    ```bash
    npx prisma migrate dev --name init
    ```

4.  Start the Server:
    ```bash
    npm run dev
    ```

## API Endpoints

Base URL: `/api/v1`

### Authentication

- `POST /auth/register` - Register a new user.
- `POST /auth/login` - Login and receive JWT.

### Products

- `GET /products` - List all products.
- `POST /products` - Create a new product (Admin only).
- `PUT /products/:id` - Update a product.
- `DELETE /products/:id` - Delete a product.

### Ingredients

- `GET /ingredients` - List all ingredients.
- `POST /ingredients` - Create a new ingredient.
- `PUT /ingredients/:id` - Update an ingredient.
- `PATCH /ingredients/:id/adjust` - Adjust stock (+/-) with reason tracking.
- `DELETE /ingredients/:id` - Delete an ingredient.

### Orders

- `GET /orders` - List all orders (Admin).
- `GET /orders/my-orders` - List logged-in user's orders.
- `POST /orders` - Place a new order.

### Inventory

- `GET /inventory` - Get current stock levels.

### Deals

- `GET /deals` - List all promotional deals.
- `GET /deals/:id` - Get single deal details.
- `POST /deals` - Create a new deal (Admin only).
- `PUT /deals/:id` - Update a deal (Admin only).
- `DELETE /deals/:id` - Delete a deal (Admin only).

## Real-Time Events (Socket.io)

The server listens and emits the following events:

| Event Name                   | Type   | Description                                             |
| :--------------------------- | :----- | :------------------------------------------------------ |
| `connection`                 | System | Client connects (with Auth Token).                      |
| `place_order`                | Listen | Client places a new order.                              |
| `new_order`                  | Emit   | Server notifies client of successful order.             |
| `new_order_received`         | Emit   | Server notifies Admins of a new order.                  |
| `update_order_status`        | Listen | Admin updates order status (e.g., PENDING -> ACCEPTED). |
| `order_status_update`        | Emit   | Server notifies client of status change.                |
| `inventory_update`           | Emit   | Live stock updates to all clients.                      |
| `low_stock_alert`            | Emit   | Alert sent to Admins when product stock is low.         |
| `low_stock_ingredient_alert` | Emit   | Alert sent to Admins when ingredient stock is low.      |

## Database Schema

The core models defined in `prisma/schema.prisma` are:

- **User**: Stores customer and admin profiles.
- **Product**: Menu items with price, category, sizes (Small/Medium/Large/Extra Large for Pizza), and image.
- **ProductVariant**: Size variants with individual pricing (e.g., Small Pizza Rs.500, Large Pizza Rs.900).
- **Recipe**: Defines ingredients and quantities required for a product.
- **Inventory**: Tracks stock for direct-sale "ready-to-sell" items (e.g., Drinks, Chips).
- **Ingredient**: Tracks stock for raw materials used in recipes (e.g., Burger Buns). Logic: 1 Burger sold = -1 Bun stock.
- **Deal**: Promotional bundles with discounted pricing and included products.
- **Order**: Stores order details, status, and total amount.
- **OrderItem**: Individual items within an order.

## Scripts

- `npm start`: Run in production mode.
- `npm run dev`: Run in development mode with nodemon.
- `npm run prisma:studio`: Open Prisma Studio database GUI.

## Inventory Management

- The **Inventory** model tracks stock only for direct‑sale products (e.g., drinks, packaged items).
- Ingredients are managed separately via the `Ingredient` model and are used only in recipe calculations.
- When an order is placed:
  - If the product has an associated `Inventory` record, its `quantity` is decremented.
  - If the product is a cooked item with a recipe, the required `Ingredient` stocks are decremented instead.
- This separation ensures that inventory levels reflect only sell‑able items, while ingredient usage is handled through recipes.
