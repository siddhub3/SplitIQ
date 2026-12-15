#!/usr/bin/env bash
set -euo pipefail

# Hardened Ubuntu/Debian VPS bootstrap for CRM Data Enrichment & Segmentation Pipeline
# Run as root or sudo from the project root directory.

if ! command -v docker >/dev/null 2>&1; then
  echo "[1/4] Installing Docker Engine & Compose plugin..."
  apt-get update -y
  apt-get install -y ca-certificates curl gnupg ufw fail2ban
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/$(. /etc/os-release && echo "$ID")/gpg | gpg --dearmor -o /etc/apt/keyrings/docker.gpg
  chmod a+r /etc/apt/keyrings/docker.gpg
  echo \
    "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/$(. /etc/os-release && echo "$ID") \
    $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | tee /etc/apt/sources.list.d/docker.list >/dev/null
  apt-get update -y
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
else
  echo "[1/4] Docker already installed."
fi

echo "[2/4] Configuring UFW firewall (allow only SSH 22, HTTP 80, HTTPS 443)..."
if command -v ufw >/dev/null 2>&1; then
  ufw allow 22/tcp
  ufw allow 80/tcp
  ufw allow 443/tcp
  ufw --force enable
fi

echo "[3/4] Ensuring data directory exists..."
mkdir -p ./data
chmod 700 ./data

if [ ! -f .env ]; then
  echo "WARNING: .env file not found. Copying .env.example to .env — please set SITE_ADDRESS and ALLOWED_ORIGINS for HTTPS."
  cp .env.example .env
  chmod 600 .env
fi

echo "[4/4] Building and starting containers..."
docker compose up -d --build

echo "Deployment complete. Checking service health..."
sleep 3
docker compose ps
