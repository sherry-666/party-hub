const { createGameServer } = require('./gameServer');

const PORT = process.env.PORT || 3002;

createGameServer().server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
