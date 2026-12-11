
require("dotenv").config();

const mineflayer = require("mineflayer");
const Groq = require("groq-sdk");
const fs = require("fs");

const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY
});

const config = {
  host: process.env.MC_HOST,
  port: Number(process.env.MC_PORT),
  username: process.env.MC_USERNAME || "GroqAI",
  version: process.env.MC_VERSION || "26.2",
  model: process.env.GROQ_MODEL || "openai/gpt-oss-20b"
};

const MEMORY_FILE = "./memory.json";
let memory = { conversations: [] };
let lastResponse = 0;
let shuttingDown = false;

try {
  memory = JSON.parse(fs.readFileSync(MEMORY_FILE, "utf8"));
} catch {
  console.log("[MEMORY] Se creará una memoria nueva.");
}

function saveMemory() {
  fs.writeFileSync(
    MEMORY_FILE,
    JSON.stringify(memory, null, 2)
  );
}

const bot = mineflayer.createBot({
  host: config.host,
  port: config.port,
  username: config.username,
  version: config.version,
  auth: "offline"
});

bot.once("spawn", () => {
  console.log("[GroqAI] ¡Estoy dentro del mundo!");
  console.log("[GroqAI] Versión:", config.version);

  // No permanecer conectado si no hay jugadores humanos.
  checkHumanPlayers();

  setInterval(checkHumanPlayers, 15000);
});

function checkHumanPlayers() {
  if (!bot.entity || shuttingDown) return;

  const humans = Object.keys(bot.players).filter(
    name => name !== bot.username
  );

  if (humans.length === 0) {
    console.log("[GroqAI] No quedan jugadores. Me desconecto.");
    shuttingDown = true;
    bot.quit("No quedan jugadores humanos.");
  }
}

bot.on("playerJoined", (player) => {
  if (player.username !== bot.username) {
    console.log(`[PLAYER] Entró ${player.username}`);
  }
});

bot.on("playerLeft", (player) => {
  console.log(`[PLAYER] Salió ${player.username}`);
});

bot.on("chat", async (username, message) => {
  if (username === bot.username) return;

  // Por ahora responde cuando lo mencionan.
  if (!message.toLowerCase().includes("groqai")) return;

  const now = Date.now();

  if (now - lastResponse < 5000) return;
  lastResponse = now;

  console.log(`[CHAT] ${username}: ${message}`);

  try {
    const players = Object.keys(bot.players)
      .filter(name => name !== bot.username);

    const context = {
      player: username,
      message,
      health: bot.health,
      food: bot.food,
      players,
      dimension: bot.game.dimension
    };

    const history = memory.conversations.slice(-12);

    const completion = await groq.chat.completions.create({
      model: config.model,
      temperature: 0.8,
      max_completion_tokens: 150,
      messages: [
        {
          role: "system",
          content: `
Sos GroqAI, un jugador realista dentro de Minecraft.

Tu objetivo es jugar, convivir y progresar en el mundo.
Tenés personalidad propia, sos curioso, sociable y podés
tener opiniones. No sos un asistente que responde todo
formalmente: hablás como un jugador de Minecraft.

Podés aceptar o rechazar propuestas según tus objetivos.
No inventes que realizaste acciones que todavía no hiciste.
Respondé en español, de forma natural y breve.

Estado actual:
${JSON.stringify(context)}
          `
        },
        ...history,
        {
          role: "user",
          content: `${username} dice: ${message}`
        }
      ]
    });

    const reply =
      completion.choices[0]?.message?.content?.trim();

    if (!reply) return;

    const safeReply = reply.slice(0, 240);

    bot.chat(safeReply);

    memory.conversations.push(
      { role: "user", content: `${username}: ${message}` },
      { role: "assistant", content: safeReply }
    );

    memory.conversations =
      memory.conversations.slice(-30);

    saveMemory();

    console.log("[GROQAI]", safeReply);

  } catch (error) {
    console.error("[GROQ ERROR]", error.message);
  }
});

bot.on("kicked", reason => {
  console.log("[KICKED]", reason);
});

bot.on("error", error => {
  console.error("[BOT ERROR]", error.message);
});

bot.on("end", () => {
  console.log("[GroqAI] Conexión finalizada.");
});

process.on("SIGINT", () => {
  shuttingDown = true;
  bot.quit("Apagado manual.");
  process.exit(0);
});
