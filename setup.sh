#!/bin/bash
# ============================================================
#  Jeopardy! Clone — Raspberry Pi Setup Script
#  Run as root: sudo bash setup.sh
# ============================================================
set -e

HOTSPOT_SSID="Jeopardy!"
HOTSPOT_PASSWORD="letsdouble"
HOTSPOT_INTERFACE="wlan0"
HOTSPOT_IP="10.42.0.1"
GAME_PORT=3000

echo "==> Installing dependencies..."
apt-get update -q
apt-get install -y nginx nodejs npm network-manager

echo "==> Creating hotspot with NetworkManager..."
nmcli connection delete "Jeopardy-Hotspot" 2>/dev/null || true
nmcli connection add \
  type wifi \
  ifname "$HOTSPOT_INTERFACE" \
  con-name "Jeopardy-Hotspot" \
  autoconnect yes \
  ssid "$HOTSPOT_SSID" \
  -- \
  wifi-sec.key-mgmt wpa-psk \
  wifi-sec.psk "$HOTSPOT_PASSWORD" \
  wifi.mode ap \
  ipv4.method shared \
  ipv4.addresses "$HOTSPOT_IP/24"

nmcli connection up "Jeopardy-Hotspot"
echo "    Hotspot '$HOTSPOT_SSID' active on $HOTSPOT_IP"

echo "==> Setting up game server..."
GAME_DIR="/opt/jeopardy"
mkdir -p "$GAME_DIR"
cp -r ./game-server/* "$GAME_DIR/"
cd "$GAME_DIR"
npm install --production

echo "==> Configuring nginx reverse proxy..."
cat > /etc/nginx/sites-available/jeopardy <<'NGINX'
server {
    listen 80 default_server;
    server_name _;

    # WebSocket proxy
    location /ws {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_read_timeout 86400;
    }

    # Game API
    location /api/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
    }

    # Static files (HTML pages)
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
    }
}
NGINX

ln -sf /etc/nginx/sites-available/jeopardy /etc/nginx/sites-enabled/jeopardy
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx

echo "==> Creating systemd service..."
cat > /etc/systemd/system/jeopardy.service <<SERVICE
[Unit]
Description=Jeopardy Game Server
After=network.target

[Service]
ExecStart=/usr/bin/node /opt/jeopardy/server.js
WorkingDirectory=/opt/jeopardy
Restart=always
RestartSec=5
User=nobody
Environment=NODE_ENV=production PORT=3000

[Install]
WantedBy=multi-user.target
SERVICE

systemctl daemon-reload
systemctl enable jeopardy
systemctl start jeopardy

echo ""
echo "=================================================="
echo "  ✅  Jeopardy! is LIVE"
echo "  📡  WiFi: '$HOTSPOT_SSID'  Password: '$HOTSPOT_PASSWORD'"
echo "  📺  Board (project this): http://$HOTSPOT_IP/board"
echo "  🎮  Players join at:      http://$HOTSPOT_IP"
echo "  🎙️   Host controls:        http://$HOTSPOT_IP/host"
echo "=================================================="
