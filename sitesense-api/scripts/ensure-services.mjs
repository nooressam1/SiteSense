import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

try {
  process.loadEnvFile?.();
} catch {
  // .env is optional
}

const POSTGRES_CONTAINER = "sitesense-postgres";
const REDIS_CONTAINER = "sitesense-redis";
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0"]);
const DOCKER_DESKTOP_PATH = "C:\\Program Files\\Docker\\Docker\\Docker Desktop.exe";
const DOCKER_WAIT_TIMEOUT_MS = 60_000;
const SERVICE_WAIT_TIMEOUT_MS = 30_000;

function isLocalHostname(hostname) {
  return !hostname || LOCAL_HOSTS.has(hostname.toLowerCase());
}

function isLocalUrl(rawUrl) {
  const value = rawUrl?.trim();
  if (!value) return true;
  try {
    return isLocalHostname(new URL(value).hostname);
  } catch {
    return true;
  }
}

function getNeededContainers() {
  const containers = [];

  if (isLocalUrl(process.env.DATABASE_URL)) {
    containers.push(POSTGRES_CONTAINER);
  }

  const redisUrl = process.env.REDIS_URL?.trim();
  const redisHost = process.env.REDIS_HOST?.trim();
  const needsLocalRedis = redisUrl
    ? isLocalUrl(redisUrl)
    : isLocalHostname(redisHost);
  if (needsLocalRedis) {
    containers.push(REDIS_CONTAINER);
  }

  return containers;
}

function run(cmd, args) {
  execFileSync(cmd, args, { stdio: "ignore" });
}

function isDockerReady() {
  try {
    run("docker", ["info"]);
    return true;
  } catch {
    return false;
  }
}

async function ensureDockerRunning() {
  if (isDockerReady()) return;

  if (process.platform === "win32" && existsSync(DOCKER_DESKTOP_PATH)) {
    console.log("[services] Starting Docker Desktop...");
    const child = spawn(DOCKER_DESKTOP_PATH, [], {
      detached: true,
      stdio: "ignore",
    });
    child.unref();
  } else {
    console.log("[services] Waiting for Docker daemon...");
  }

  const deadline = Date.now() + DOCKER_WAIT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (isDockerReady()) {
      console.log("[services] Docker is ready.");
      return;
    }
    await delay(1500);
  }

  throw new Error(
    "Timed out waiting for Docker to start. Please open Docker Desktop and try again.",
  );
}

async function waitForServices(containers) {
  const deadline = Date.now() + SERVICE_WAIT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    try {
      if (containers.includes(POSTGRES_CONTAINER)) {
        run("docker", ["exec", POSTGRES_CONTAINER, "pg_isready"]);
      }
      if (containers.includes(REDIS_CONTAINER)) {
        run("docker", ["exec", REDIS_CONTAINER, "redis-cli", "ping"]);
      }
      return;
    } catch {
      await delay(500);
    }
  }
  throw new Error(`Timed out waiting for ${containers.join(" and ")} to become ready.`);
}

async function main() {
  const containers = getNeededContainers();
  if (containers.length === 0) {
    console.log("[services] Using remote Postgres and Redis from .env — skipping local Docker.");
    return;
  }
  await ensureDockerRunning();
  console.log(`[services] Ensuring ${containers.join(", ")} are running...`);
  execFileSync("docker", ["start", ...containers], { stdio: "inherit" });
  await waitForServices(containers);
  console.log(`[services] ${containers.join(" and ")} are ready.`);
}

main().catch((err) => {
  console.error("[services]", err instanceof Error ? err.message : err);
  process.exit(1);
});
