const mineflayer = require('mineflayer');
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder');
const mcDataLoader = require('minecraft-data');
const Vec3 = require('vec3');

// ======================================================
// CONFIG
// ======================================================
const HOST = 'FairplayS.aternos.me';
const PORT = 55726;
const USERNAME = 'SurvivalBot';
const VERSION = '1.21.11'; // CHANGE to your exact server version
const OWNER = 'vanko070509'; // CHANGE to your exact in-game username
const AUTH = 'offline'; // cracked/local server = offline

const SEARCH_RADIUS = 32;
const TREE_RADIUS = 48;
const ORE_RADIUS = 32;
const FOLLOW_RANGE = 3;
const MAX_ACTION_DISTANCE = 5;

// ======================================================
// BOT SETUP
// ======================================================
const bot = mineflayer.createBot({
  host: HOST,
  port: PORT,
  username: USERNAME,
  version: VERSION,
  auth: AUTH
});

bot.loadPlugin(pathfinder);

let mcData;
let defaultMove;

// ======================================================
// GLOBAL STATE
// ======================================================
const state = {
  stopped: false,
  currentTask: null,
  basePosition: null,
  followActive: false,
  taskId: 0
};

// ======================================================
// BASIC HELPERS
// ======================================================
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function log(msg) {
  console.log(`[BOT] ${msg}`);
}

function say(msg) {
  try {
    bot.chat(msg);
  } catch {}
}

function nextTaskId() {
  state.taskId += 1;
  return state.taskId;
}

function currentTaskCancelled(taskId) {
  return state.stopped || taskId !== state.taskId;
}

function startTask(name) {
  state.stopped = false;
  state.currentTask = name;
  state.followActive = false;
  nextTaskId();
  log(`Started task: ${name}`);
}

function stopAllTasks(announce = true) {
  state.stopped = true;
  state.followActive = false;
  state.currentTask = null;
  nextTaskId();

  try {
    bot.pathfinder.setGoal(null);
    bot.pathfinder.stop();
  } catch {}

  bot.clearControlStates();
  bot.setControlState('forward', false);
  bot.setControlState('back', false);
  bot.setControlState('left', false);
  bot.setControlState('right', false);
  bot.setControlState('jump', false);
  bot.setControlState('sprint', false);
  bot.setControlState('sneak', false);

  if (announce) say('Stopped.');
  log('All tasks stopped.');
}

function isOwner(username) {
  return username === OWNER;
}

function getPlayerEntity(username) {
  const player = bot.players[username];
  return player && player.entity ? player.entity : null;
}

function isInventoryFull() {
  return bot.inventory.emptySlotCount() === 0;
}

function isSpruceLog(block) {
  return block && block.name === 'spruce_log';
}

function isOre(block) {
  return block && block.name.includes('ore');
}

function isHostileMob(entity) {
  if (!entity || entity.type !== 'mob') return false;
  const hostileNames = [
    'zombie', 'skeleton', 'creeper', 'spider', 'witch',
    'drowned', 'husk', 'stray', 'enderman', 'pillager',
    'slime', 'magma_cube', 'phantom'
  ];
  return hostileNames.some(n => entity.name && entity.name.includes(n));
}

function isToolItem(item) {
  if (!item) return false;
  return (
    item.name.includes('_axe') ||
    item.name.includes('_pickaxe') ||
    item.name.includes('_sword') ||
    item.name.includes('_shovel') ||
    item.name.includes('_hoe')
  );
}

function hasAxe() {
  return bot.inventory.items().some(i => i.name.includes('_axe'));
}

function hasPickaxe() {
  return bot.inventory.items().some(i => i.name.includes('_pickaxe'));
}

function findBestItem(priorityNames) {
  for (const name of priorityNames) {
    const item = bot.inventory.items().find(i => i.name.includes(name));
    if (item) return item;
  }
  return null;
}

// ======================================================
// MOVEMENT
// ======================================================
async function goTo(position, range = 1, taskId = state.taskId) {
  if (!position || currentTaskCancelled(taskId)) return false;

  try {
    say(`Moving to ${Math.floor(position.x)} ${Math.floor(position.y)} ${Math.floor(position.z)}`);

    bot.pathfinder.setMovements(defaultMove);

    await bot.pathfinder.goto(
      new goals.GoalNear(
        Math.floor(position.x),
        Math.floor(position.y),
        Math.floor(position.z),
        range
      )
    );

    return !currentTaskCancelled(taskId);
  } catch (err) {
    log(`goTo failed: ${err.message}`);
    say(`Path failed: ${err.message}`);
    return false;
  }
}
async function goToPlayer(username, taskId = state.taskId) {
  const entity = getPlayerEntity(username);
  if (!entity) return false;
  return await goTo(entity.position, 2, taskId);
}

async function returnToBase(taskId = state.taskId) {
  if (!state.basePosition) {
    say('Base not set. Use: bot setbase');
    return false;
  }

  say('Returning to base...');
  return await goTo(state.basePosition, 2, taskId);
}

async function followPlayer(username) {
  const taskId = state.taskId;
  state.followActive = true;
  say(`Following ${username}`);

  while (!currentTaskCancelled(taskId) && state.followActive) {
    const entity = getPlayerEntity(username);

    if (!entity) {
      await sleep(1000);
      continue;
    }

    try {
      bot.pathfinder.setGoal(new goals.GoalFollow(entity, FOLLOW_RANGE), true);
    } catch (err) {
      log(`Follow error: ${err.message}`);
    }

    await sleep(1000);
  }

  try {
    bot.pathfinder.setGoal(null);
    bot.pathfinder.stop();
  } catch {}
}

// ======================================================
// TOOL MANAGEMENT
// ======================================================
async function equipBestAxe() {
  const axe = findBestItem([
    'netherite_axe',
    'diamond_axe',
    'iron_axe',
    'stone_axe',
    'wooden_axe',
    'golden_axe'
  ]);

  if (!axe) return false;

  try {
    await bot.equip(axe, 'hand');
    return true;
  } catch (err) {
    log(`Equip axe failed: ${err.message}`);
    return false;
  }
}

async function equipBestPickaxe() {
  const pickaxe = findBestItem([
    'netherite_pickaxe',
    'diamond_pickaxe',
    'iron_pickaxe',
    'stone_pickaxe',
    'wooden_pickaxe',
    'golden_pickaxe'
  ]);

  if (!pickaxe) return false;

  try {
    await bot.equip(pickaxe, 'hand');
    return true;
  } catch (err) {
    log(`Equip pickaxe failed: ${err.message}`);
    return false;
  }
}

async function equipBestSword() {
  const sword = findBestItem([
    'netherite_sword',
    'diamond_sword',
    'iron_sword',
    'stone_sword',
    'wooden_sword',
    'golden_sword'
  ]);

  if (!sword) return false;

  try {
    await bot.equip(sword, 'hand');
    return true;
  } catch {
    return false;
  }
}

// ======================================================
// INVENTORY CLEAN
// ======================================================
async function cleanInventory(taskId = state.taskId) {
  say('Cleaning inventory...');

  const items = bot.inventory.items().filter(item => !isToolItem(item));

  for (const item of items) {
    if (currentTaskCancelled(taskId)) return;

    try {
      await bot.tossStack(item);
      await sleep(200);
    } catch (err) {
      log(`Failed to toss ${item.name}: ${err.message}`);
    }
  }

  say('Inventory cleaned.');
}

// ======================================================
// BLOCK SEARCH
// ======================================================
function getNearbyBlocks(predicate, radius = SEARCH_RADIUS) {
  const blocks = [];
  const origin = bot.entity.position.floored();

  for (let x = -radius; x <= radius; x++) {
    for (let y = -5; y <= 20; y++) {
      for (let z = -radius; z <= radius; z++) {
        const pos = origin.offset(x, y, z);
        const block = bot.blockAt(pos);
        if (block && predicate(block)) {
          blocks.push(block);
        }
      }
    }
  }

  return blocks;
}

function findNearestSpruceLog() {
  const logs = getNearbyBlocks(isSpruceLog, TREE_RADIUS);

  if (!logs.length) return null;

  logs.sort((a, b) => {
    return a.position.distanceTo(bot.entity.position) - b.position.distanceTo(bot.entity.position);
  });

  return logs[0];
}

function findNearestOre() {
  const ores = getNearbyBlocks(isOre, ORE_RADIUS);

  if (!ores.length) return null;

  ores.sort((a, b) => {
    return a.position.distanceTo(bot.entity.position) - b.position.distanceTo(bot.entity.position);
  });

  return ores[0];
}

// ======================================================
// DIGGING
// ======================================================
async function digBlock(block, taskId = state.taskId) {
  if (!block || currentTaskCancelled(taskId)) return false;

  try {
    const dist = bot.entity.position.distanceTo(block.position);

    if (dist > MAX_ACTION_DISTANCE) {
      const moved = await goTo(block.position, 1, taskId);
      if (!moved) return false;
    }

    const current = bot.blockAt(block.position);
    if (!current) return false;

    if (!bot.canDigBlock(current)) {
      say(`Can't dig ${current.name}`);
      return false;
    }

    await bot.lookAt(current.position.offset(0.5, 0.5, 0.5), true);
    await bot.dig(current, true);
    return true;
  } catch (err) {
    log(`digBlock failed: ${err.message}`);
    return false;
  }
}

// ======================================================
// WOOD TASK
// ======================================================
async function cutSpruceTree(taskId = state.taskId) {
  const startLog = findNearestSpruceLog();

  if (!startLog) {
    say('No spruce tree found.');
    return false;
  }

  const hasTool = await equipBestAxe();
  if (!hasTool) {
    say('No axe found.');
    return false;
  }

  say(`Going to spruce tree at ${startLog.position.x}, ${startLog.position.y}, ${startLog.position.z}`);

  const reached = await goTo(startLog.position, 2, taskId);
  if (!reached) {
    say('Could not reach tree.');
    return false;
  }

  // Cut vertically upward from trunk base
  let cutCount = 0;
  let pos = startLog.position.clone();

  // Move down to lowest log of that trunk
  while (true) {
    const below = bot.blockAt(pos.offset(0, -1, 0));
    if (below && below.name === 'spruce_log') {
      pos = pos.offset(0, -1, 0);
    } else {
      break;
    }
  }

  say('Cutting tree...');

  for (let i = 0; i < 30; i++) {
    if (currentTaskCancelled(taskId)) return false;

    const block = bot.blockAt(pos);
    if (!block || block.name !== 'spruce_log') break;

    const dug = await digBlock(block, taskId);
    if (!dug) break;

    cutCount++;
    pos = pos.offset(0, 1, 0);
    await sleep(200);
  }

  if (cutCount === 0) {
    say('Failed to cut tree.');
    return false;
  }

  await sleep(1000);
  await cleanInventory(taskId);
  say(`Cut ${cutCount} log(s).`);
  return true;
}

async function woodTask() {
  startTask('wood');
  const taskId = state.taskId;

  say('Starting wood task...');

  while (!currentTaskCancelled(taskId)) {
    const tree = findNearestSpruceLog();

    if (!tree) {
      say('No spruce trees nearby.');
      break;
    }

    const success = await cutSpruceTree(taskId);
    if (!success) break;

    await sleep(1000);
  }

  say('Wood task ended.');
}

// ======================================================
// MINING TASK
// ======================================================
async function mineNearestOre(taskId = state.taskId) {
  const ore = findNearestOre();

  if (!ore) {
    say('No ore found.');
    return false;
  }

  const hasTool = await equipBestPickaxe();
  if (!hasTool) {
    say('No pickaxe found.');
    return false;
  }

  say(`Mining ${ore.name} at ${ore.position.x}, ${ore.position.y}, ${ore.position.z}`);

  const success = await digBlock(ore, taskId);
  if (!success) {
    say('Failed to mine ore.');
    return false;
  }

  await sleep(500);
  return true;
}

async function mineTask() {
  startTask('mine');
  const taskId = state.taskId;

  say('Starting mining task...');

  while (!currentTaskCancelled(taskId)) {
    if (isInventoryFull()) {
      await cleanInventory(taskId);
    }

    const ore = findNearestOre();
    if (!ore) {
      say('No ores nearby.');
      break;
    }

    const success = await mineNearestOre(taskId);
    if (!success) break;

    await sleep(1000);
  }

  await cleanInventory(taskId);
  say('Mining task ended.');
}

// ======================================================
// COMBAT
// ======================================================
async function defendAgainst(entity) {
  if (!entity || !isHostileMob(entity)) return;

  try {
    await equipBestSword();

    if (bot.entity.position.distanceTo(entity.position) < 4.5) {
      bot.attack(entity);
    }
  } catch (err) {
    log(`Combat error: ${err.message}`);
  }
}

// ======================================================
// COMMANDS
// ======================================================
async function handleOwnerCommand(username, message) {
  if (!isOwner(username)) return;

  const text = message.trim().toLowerCase();

  if (!text.startsWith('bot ')) return;

  const cmd = text.slice(4).trim();

  try {
    switch (cmd) {
      case 'wood':
        stopAllTasks(false);
        woodTask().catch(err => {
          log(`woodTask error: ${err.message}`);
          say('Wood task failed.');
        });
        break;

      case 'mine':
        stopAllTasks(false);
        mineTask().catch(err => {
          log(`mineTask error: ${err.message}`);
          say('Mining task failed.');
        });
        break;

      case 'follow':
        stopAllTasks(false);
        startTask('follow');
        followPlayer(username).catch(err => {
          log(`follow error: ${err.message}`);
          say('Follow failed.');
        });
        break;

      case 'come':
        stopAllTasks(false);
        startTask('come');
        say('Coming...');
        await goToPlayer(username, state.taskId);
        say('Arrived.');
        break;

      case 'setbase':
        state.basePosition = bot.entity.position.floored();
        say(`Base set at ${state.basePosition.x}, ${state.basePosition.y}, ${state.basePosition.z}`);
        break;

      case 'base':
        stopAllTasks(false);
        startTask('base');
        await returnToBase(state.taskId);
        say('At base.');
        break;

      case 'clean':
        stopAllTasks(false);
        startTask('clean');
        await cleanInventory(state.taskId);
        break;

      case 'stop':
        stopAllTasks(true);
        break;

      case 'leave':
        say('Leaving server.');
        stopAllTasks(false);
        bot.quit('Leaving server');
        process.exit(0);
        break;

      case 'help':
        say('Commands: bot wood, bot mine, bot follow, bot come, bot base, bot setbase, bot clean, bot stop, bot leave');
        break;

      default:
        say(`Unknown command: ${cmd}`);
        break;
    }
  } catch (err) {
    log(`Command error: ${err.message}`);
    say(`Command failed: ${cmd}`);
  }
}

// ======================================================
// EVENTS
// ======================================================
bot.once('spawn', () => {
  mcData = mcDataLoader(bot.version);
  defaultMove = new Movements(bot, mcData);

  // Make pathfinding more survival-practical
  defaultMove.canDig = true;
  defaultMove.allow1by1towers = false;
  defaultMove.allowParkour = false;
  defaultMove.canOpenDoors = true;
  defaultMove.maxDropDown = 1;
  defaultMove.scafoldingBlocks = [];

  bot.pathfinder.setMovements(defaultMove);

  log(`Spawned on version ${bot.version}`);
  say(`Bot online. Owner: ${OWNER}. Use: bot help`);
});

bot.on('chat', async (username, message) => {
  if (username === bot.username) return;
  await handleOwnerCommand(username, message);
});

bot.on('whisper', async (username, message) => {
  if (username === bot.username) return;
  await handleOwnerCommand(username, message);
});

bot.on('entityHurt', async (entity) => {
  if (!entity || entity.id !== bot.entity.id) return;

  const hostile = Object.values(bot.entities)
    .filter(e => isHostileMob(e))
    .sort((a, b) =>
      a.position.distanceTo(bot.entity.position) - b.position.distanceTo(bot.entity.position)
    )[0];

  if (hostile) {
    await defendAgainst(hostile);
  }
});

bot.on('physicsTick', async () => {
  const hostile = Object.values(bot.entities).find(e =>
    isHostileMob(e) && e.position.distanceTo(bot.entity.position) < 3
  );

  if (hostile) {
    await defendAgainst(hostile);
  }
});

bot.on('death', () => {
  stopAllTasks(false);
  say('I died.');
});

bot.on('kicked', (reason, loggedIn) => {
  console.log('================ KICK DEBUG ================');
  console.log('Logged in:', loggedIn);
  console.log('Raw reason:', reason);
  console.log('JSON reason:', JSON.stringify(reason, null, 2));
  console.log('===========================================');

  log(`Kicked: ${JSON.stringify(reason)}`);
});

bot.on('error', (err) => {
  console.log('================ ERROR DEBUG ================');
  console.log(err);
  console.log('============================================');
  log(`Error: ${err.message}`);
});

bot.on('end', () => {
  log('Connection ended.');
});

// ======================================================
// TERMINAL COMMANDS
// ======================================================
process.stdin.resume();
process.stdin.setEncoding('utf8');

process.stdin.on('data', (input) => {
  const cmd = input.trim().toLowerCase();

  if (cmd === 'leave' || cmd === 'exit' || cmd === 'quit') {
    console.log('[TERMINAL] Disconnecting bot...');
    stopAllTasks(false);
    bot.quit('Disconnected from terminal command');
    process.exit(0);
  }

  if (cmd === 'stop') {
    console.log('[TERMINAL] Stopping tasks...');
    stopAllTasks(true);
  }

  if (cmd === 'help') {
    console.log('Terminal commands: leave, exit, quit, stop, help');
  }
});

process.on('SIGINT', () => {
  stopAllTasks(false);
  log('Shutting down...');
  process.exit(0);
});