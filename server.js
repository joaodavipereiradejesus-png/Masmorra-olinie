const express = require('express');
const WebSocket = require('ws');
const http = require('http');

const app = express();
const servidor = http.createServer(app);
const wss = new WebSocket.Server({ server: servidor });

app.use(express.static(__dirname));

app.get('/', (req, res) => {
    res.sendFile(__dirname + '/index.html');
});

let jogadoresConectados = [];

wss.on('connection', (ws) => {
    console.log("✅ Um jogador se conectou!");

    jogadoresConectados.push(ws);

    ws.on('message', (mensagem) => {
        jogadoresConectados.forEach(jogador => {
            if(jogador !== ws && jogador.readyState === WebSocket.OPEN){
                jogador.send(mensagem);
            }
        });
    });

    ws.on('close', () => {
        console.log("❌ Um jogador se desconectou!");
        jogadoresConectados = jogadoresConectados.filter(j => j !== ws);
    });
});

const PORTA = process.env.PORT || 3000;
servidor.listen(PORTA, () => {
    console.log(`🚀 Servidor rodando na porta ${PORTA}!`);
});
