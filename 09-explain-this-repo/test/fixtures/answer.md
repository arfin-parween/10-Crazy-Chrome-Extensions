Auth is one small middleware, `src/middleware/auth.js`. It reads the `x-user` header and answers 401 when it's missing. Only the cart routes use it: `src/app.js` puts it in front of `/api/cart`.

There are no passwords, logins or sessions in the files I was given.
