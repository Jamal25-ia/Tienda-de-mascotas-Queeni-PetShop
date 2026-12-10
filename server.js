const express = require('express');
const path = require('path');

const app = express();
const PORT = 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

let contador = 0;

app.get('/api/estado', (req, res) => {
  res.json({
    contador,
    horaServidor: new Date().toLocaleTimeString()
  });
});

app.post('/api/incrementar', (req, res) => {
  contador += 1;
  res.json({
    contador,
    horaServidor: new Date().toLocaleTimeString()
  });
});

app.listen(PORT, () => {
  console.log(`Servidor activo en http://localhost:${PORT}`);
});