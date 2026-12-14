## 🔥 The roast
This server stores its database password in plain sight, builds SQL by gluing strings together, and answers a delete with "deleted maybe". It's less a to-do API and more a to-do list *for attackers*.

## 🐛 Real problems
- **Lines 12, 19 and 25: SQL injection.** `req.query.user`, `req.body.title` and `req.params.id` go straight into the SQL string. `?user=' OR '1'='1` returns every user's todos.
- **Line 7: hard-coded root password.** `admin123` is now in your git history forever. Read it from an environment variable.
- **Lines 12-14: errors are ignored.** If the query fails, `rows` is `undefined` and the client gets an empty 200.
- **Line 18: `cache` grows forever.** Every new title adds a key and nothing removes them.
- **Line 24: a busy loop.** A million empty iterations block every other request for no reason.
- **Line 26: "deleted maybe".** The response doesn't say whether anything was deleted.

## 🛠 Fix this first
Use placeholders, so the driver escapes the values:
```js
db.query("SELECT * FROM todos WHERE user = ?", [req.query.user], (err, rows) => {
  if (err) return res.status(500).send("database error");
  res.json(rows);
});
```

## ✅ What's actually good
- It's short and easy to follow, so fixing it will be quick.
- `express.json()` is set up before the routes that need it.

Score: 3/10
