## 🗺 In one breath
tiny-shop is a small online shop: an Express API with an in-memory cart and a plain HTML front end. It's built with Node.js and Express, and **`npm start`** runs it.

## 🏗 The architecture
- `src/server.js` starts the HTTP server on port 3000.
- `src/app.js` builds the Express app: JSON parsing, the `src/middleware/auth.js` check, the routes and the static files in `public/`.
- `src/routes/` holds one file per resource: `src/routes/products.js` and `src/routes/cart.js`.
- `src/db.js` loads `data/products.json` once and keeps carts in a `Map`.
- `public/` is the front end: `index.html` and `public/app.js`.

## 🧭 Map
```
browser ── public/app.js
   │ fetch /api/*
   ▼
src/server.js → src/app.js → src/routes/*.js → src/db.js
```

## 🔄 How it works
1. The browser loads `public/index.html`, which runs `public/app.js`.
2. `public/app.js` calls `GET /api/products`, handled in `src/routes/products.js`.
3. Adding to the cart sends `POST /api/cart`; `src/middleware/auth.js` checks the `x-user` header first.
4. `src/routes/cart.js` stores the item through `src/db.js`.

## 🚪 Where to start
1. `README.md`: what it does and how to run it.
2. `src/app.js`: how the pieces are wired together.
3. `src/routes/cart.js`: most of the logic.
4. `src/db.js`: where the data lives.
5. `src/session/store.js`: how sessions are kept.

## 🧪 Run it
```bash
npm install
npm start
npm test
```

## ⚠️ Watch out for
- Carts live in memory, so a restart empties them.
- There are two files called `app.js`: `src/app.js` is the server, `public/app.js` runs in the browser.
