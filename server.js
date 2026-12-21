const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(express.static(path.join(__dirname)));

const WIDTH = 20;
const HEIGHT = 13;
const FLOORS = 7;

const FLOOR_MONSTERS = [
  [{name:"Slime",hp:25,maxHp:25,x:2,y:2},{name:"Slime",hp:25,maxHp:25,x:5,y:6}],
  [{name:"Morcego",hp:35,maxHp:35,x:3,y:3},{name:"Esqueleto",hp:45,maxHp:45,x:7,y:5}],
  [{name:"Goblin",hp:55,maxHp:55,x:4,y:4},{name:"Esqueleto",hp:45,maxHp:45,x:8,y:7}],
  [{name:"Orc",hp:70,maxHp:70,x:5,y:5},{name:"Goblin",hp:55,maxHp:55,x:9,y:3}],
  [{name:"Troll",hp:90,maxHp:90,x:6,y:6},{name:"Orc",hp:70,maxHp:70,x:10,y:4}],
  [{name:"Troll",hp:90,maxHp:90,x:7,y:7},{name:"Troll",hp:90,maxHp:90,x:11,y:5}],
  [{name:"Dragão",hp:250,maxHp:250,x:10,y:6}]
];

const WALLS = [
  {x:5,y:3},{x:6,y:3},{x:7,y:3},
  {x:12,y:6},{x:13,y:6},{x:14,y:6},
  {x:8,y:9},{x:9,y:9},{x:10,y:9}
];

function isWall(x,y){
  return WALLS.some(w=>w.x===x&&w.y===y) || x<0 || x>=WIDTH || y<0 || y>=HEIGHT;
}

let players = {};

wss.on('connection', ws => {
  let id = Math.random().toString(36).slice(2,10);
  
  ws.on('message', msg => {
    try{
      let data = JSON.parse(msg);
      
      if(data.type === "join"){
        players[id] = {
          id,
          name: data.name || "Guerreiro",
          cls: data.cls || "espartano",
          x: 2,
          y: 2,
          hp: 100,
          maxHp: 100,
          level: 1,
          xp: 0,
          floor: 1,
          potions: 3
        };
        broadcastState();
      }
      
      if(data.type === "move" && players[id]){
        let p = players[id];
        let nx = p.x + data.dx;
        let ny = p.y + data.dy;
        if(!isWall(nx,ny)){
          p.x = nx;
          p.y = ny;
        }
        broadcastState();
      }
      
      if(data.type === "attack" && players[id]){
        broadcastState();
      }
      
      if(data.type === "potion" && players[id]){
        let p = players[id];
        if(p.potions > 0 && p.hp < p.maxHp){
          p.potions--;
          p.hp = Math.min(p.maxHp, p.hp + 40);
        }
        broadcastState();
      }
      
    }catch(e){console.error(e)}
  });
  
  ws.on('close', () => {
    delete players[id];
    broadcastState();
  });
});

function broadcastState(){
  wss.clients.forEach(client => {
    if(client.readyState === WebSocket.OPEN){
      client.send(JSON.stringify({
        width: WIDTH,
        height: HEIGHT,
        players,
        monsters: FLOOR_MONSTERS[0],
        log: "Bem-vindo à Masmorra Sombria!"
      }));
    }
  });
}

const PORT = process.env.PORT || 8080;
server.listen(PORT, () => {
  console.log("Torre rodando na porta " + PORT);
});
