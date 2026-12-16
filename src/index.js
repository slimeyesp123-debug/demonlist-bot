
import fs from "node:fs/promises";
import { EmbedBuilder, Client, GatewayIntentBits } from "discord.js";

const API_URL = "https://srkysvlednpcbdpjvlsz.supabase.co/rest/v1/rpc/flz_api";
const STATE_PATH = new URL("../data/state.json", import.meta.url);

const required = ["DISCORD_TOKEN", "DISCORD_CHANNEL_ID", "SUPABASE_PUBLISHABLE_KEY"];

for (const name of required) {
  if (!process.env[name]?.trim()) {
    throw new Error(`Falta la variable de entorno ${name}.`);
  }
}

function stableRecordKey(item) {
  return [
    item.profileId ?? "",
    item.levelId ?? "",
    item.date ?? "",
    item.percent ?? ""
  ].join("|");
}

function makeSnapshot(data) {
  const levels = Array.isArray(data.levels) ? data.levels : [];
  const history = Array.isArray(data.history) ? data.history : [];
  const records = Array.isArray(data.records) ? data.records : [];

  return {
    levels: levels.map((level, index) => ({
      id: level.id,
      name: level.name ?? "Nivel sin nombre",
      position: index + 1,
      gdId: level.gdId ?? null,
      video: level.video ?? null
    })),
    history: history.map(item => ({
      ...item,
      key: stableRecordKey(item)
    })).sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()),
    records
  };
}

async function fetchRayoData() {
  const key = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();

  console.log("Supabase URL:", API_URL);
  console.log("Key exists:", Boolean(key));
  console.log("Key length:", key?.length);
  console.log("Key prefix:", key?.slice(0, 14));

  if (!key) {
    throw new Error("SUPABASE_PUBLISHABLE_KEY está vacía.");
  }

  const response = await fetch(API_URL, {
    method: "POST",
    headers: {
      apikey: key,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ op: "list", p: {} })
  });

  if (!response.ok) {
    throw new Error(
      `Supabase respondió ${response.status}: ${await response.text()}`
    );
  }

  const data = await response.json();

  if (
    !data ||
    !Array.isArray(data.levels) ||
    !Array.isArray(data.history) ||
    !Array.isArray(data.records)
  ) {
    throw new Error(
      "La respuesta de Supabase no tiene la estructura esperada."
    );
  }

  return data;
}

async function readState() {
  try {
    return JSON.parse(await fs.readFile(STATE_PATH, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function saveState(snapshot) {
  await fs.writeFile(
    STATE_PATH,
    JSON.stringify(snapshot, null, 2) + "\n",
    "utf8"
  );
}

function recordDetails(historyItem, records) {
  return records.find(record =>
    record.profileId === historyItem.profileId &&
    record.levelId === historyItem.levelId &&
    record.date === historyItem.date
  ) ?? {};
}

function embed(title, description, color = 0xF1C40F) {
  return new EmbedBuilder()
    .setColor(color)
    .setTitle(title)
    .setDescription(description.slice(0, 4000))
    .setFooter({ text: "RayoDL changes" })
    .setTimestamp(new Date());
}

async function publish(channel, title, description, color) {
  await channel.send({ embeds: [embed(title, description, color)] });
}

function diffSnapshots(previous, current) {
  const events = [];
  const oldLevels = new Map(previous.levels.map(level => [level.id, level]));
  const newLevels = new Map(current.levels.map(level => [level.id, level]));

  for (const level of current.levels) {
    if (!oldLevels.has(level.id)) {
      events.push({ type: "level_added", level });
    }
  }

  for (const level of previous.levels) {
    if (!newLevels.has(level.id)) {
      events.push({ type: "level_removed", level });
    }
  }

  for (const level of current.levels) {
    const old = oldLevels.get(level.id);
    if (old && old.position !== level.position) {
      events.push({
        type: "position",
        level,
        oldPosition: old.position,
        newPosition: level.position
      });
    }
  }

  const oldHardest = previous.levels[0] ?? null;
  const newHardest = current.levels[0] ?? null;

  if (newHardest && oldHardest && newHardest.id !== oldHardest.id) {
    events.push({
      type: "hardest",
      oldLevel: oldHardest,
      newLevel: newHardest
    });
  }

  const oldHistory = new Set(previous.history.map(item => item.key));
  const oldVictorsByLevel = new Set(
    previous.history
      .filter(item => Number(item.percent) >= 100)
      .map(item => item.levelId)
  );

  for (const item of current.history) {
    if (oldHistory.has(item.key)) continue;

    const details = recordDetails(item, current.records);
    events.push({ type: "record", item, details });

    if (Number(item.percent) >= 100) {
      events.push({
        type: "victor",
        item,
        details,
        firstVictor: !oldVictorsByLevel.has(item.levelId)
      });
    }
  }

  return events;
}

async function main() {
  const forceRun = process.env.FORCE_RUN === "true";

  const localHour = Number(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Madrid",
    hour: "2-digit",
    hourCycle: "h23"
  }).format(new Date()));

  if (!forceRun && localHour !== 20) {
    console.log(`No toca ejecutar: hora de Madrid ${localHour}:00.`);
    return;
  }

  const client = new Client({
    intents: [GatewayIntentBits.Guilds]
  });

  try {
    await client.login(process.env.DISCORD_TOKEN);

    const channel = await client.channels.fetch(
      process.env.DISCORD_CHANNEL_ID
    );

    if (!channel || !channel.isTextBased() || !channel.send) {
      throw new Error(
        "No se encuentra el canal de Discord o no permite enviar mensajes."
      );
    }

    const data = await fetchRayoData();
    const current = makeSnapshot(data);
    const previous = await readState();

    if (!previous) {
      await saveState(current);
      console.log(
        "Primera ejecución: copia inicial guardada. No se publican datos antiguos."
      );
      return;
    }

    const events = diffSnapshots(previous, current);

    for (const event of events) {
      if (event.type === "record") {
        const name = event.details.alias ?? "Jugador";
        const level = event.item.levelName ?? "Nivel";
        const video = event.details.video
          ? `\n[Ver récord](${event.details.video})`
          : "";

        await publish(
          channel,
          "🏆 Nuevo récord aprobado",
          `**${name}** ha conseguido **${event.item.percent}%** en **${level}**.${video}`
        );

      } else if (event.type === "victor") {
        const name = event.details.alias ?? "Jugador";
        const level = event.item.levelName ?? "Nivel";
        const label = event.firstVictor
          ? "🥇 First Victor"
          : "💎 Nuevo victor";

        await publish(
          channel,
          label,
          `**${name}** ha completado **${level}** al **100%**.`
        );

      } else if (event.type === "hardest") {
        await publish(
          channel,
          "👑 Nuevo hardest",
          `**${event.newLevel.name}** pasa a ser el #1 de RayoDL.\nAnterior: **${event.oldLevel.name}**.`
        );

      } else if (event.type === "position") {
        const arrow = event.newPosition < event.oldPosition
          ? "⬆️"
          : "⬇️";

        await publish(
          channel,
          "📊 Cambio de posición",
          `**${event.level.name}**: #${event.oldPosition} → #${event.newPosition} ${arrow}.`
        );

      } else if (event.type === "level_added") {
        await publish(
          channel,
          "🆕 Nuevo nivel añadido",
          `**${event.level.name}** entra en la posición **#${event.level.position}**.`
        );

      } else if (event.type === "level_removed") {
        await publish(
          channel,
          "🗑️ Nivel eliminado",
          `**${event.level.name}** ha salido de RayoDL.`
        );
      }
    }

    await saveState(current);
    console.log(`Proceso terminado. Eventos publicados: ${events.length}.`);

  } finally {
    client.destroy();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
