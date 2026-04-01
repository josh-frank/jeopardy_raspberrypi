# 🎮 Jeopardy! on Raspberry Pi

A fully self-contained Jeopardy! clone that runs on a Raspberry Pi, broadcasts its own WiFi hotspot, and lets players join on their phones. No internet required.

## Hardware Setup

- Raspberry Pi (3B+ or newer recommended) — the battery-powered case is perfect!
- Small projector connected via HDMI (or a TV)
- Your phone to run the host panel

---

## Quick Deploy

```bash
# 1. Copy the whole project to your RPi
scp -r jeopardy-rpi/ pi@raspberrypi.local:~/

# 2. SSH in and run setup (takes ~2 minutes)
ssh pi@raspberrypi.local
cd ~/jeopardy-rpi
sudo bash setup.sh
```

That's it. The setup script:
- Creates a WiFi hotspot called **"Jeopardy!"** (password: `letsdouble`)
- Installs and starts the game server as a systemd service (auto-starts on boot)
- Configures nginx as a reverse proxy

---

## How to Run a Game

| URL | Who uses it |
|-----|------------|
| `http://10.42.0.1/board` | Project this on the screen |
| `http://10.42.0.1` | Players open on their phones |
| `http://10.42.0.1/host` | You, the host |

### Step-by-step

1. **Power on the RPi** — hotspot starts automatically
2. **Connect projector via HDMI**, open browser → `http://10.42.0.1/board` (full screen it)
3. **Players connect** to "Jeopardy!" WiFi on their phones, open `http://10.42.0.1`, enter their name
4. **Host opens** `http://10.42.0.1/host` on your phone/laptop
5. Hit **▶ START GAME** on the host panel
6. Pick a question from the mini-board grid
7. Hit **👁 Reveal Question** when ready — players see it on their phones AND the big screen
8. Players tap the **⚡ BUZZ!** button to buzz in
9. When someone buzzes, they see "Answer out loud!" — you judge with **✓ CORRECT** or **✗ WRONG**
10. Wrong answers deduct points and open buzzing for remaining players

---

## Customizing Questions

In the Host Panel, click **✏️ Edit Questions** to change any category name, question, or answer live — no server restart needed. Changes take effect immediately.

To edit the default questions permanently, edit the `gameData` object at the top of `game-server/server.js`.

---

## Changing WiFi Credentials

Edit the top of `setup.sh`:
```bash
HOTSPOT_SSID="YourGameName"
HOTSPOT_PASSWORD="yourpassword"
```
Then re-run `sudo bash setup.sh`.

---

## Service Management

```bash
# Check status
sudo systemctl status jeopardy

# View logs
sudo journalctl -u jeopardy -f

# Restart
sudo systemctl restart jeopardy

# Check hotspot
nmcli connection show Jeopardy-Hotspot
```

---

## Troubleshooting

**Hotspot not appearing?**
```bash
sudo nmcli connection up Jeopardy-Hotspot
```

**Game server not running?**
```bash
sudo systemctl start jeopardy
sudo journalctl -u jeopardy -n 50
```

**Port 80 blocked?**
```bash
sudo nginx -t
sudo systemctl status nginx
```

**Players can't connect?**
Make sure they're on the "Jeopardy!" WiFi network (not their phone's data).

---

## Architecture

```
RPi (10.42.0.1)
├── NetworkManager hotspot (wlan0, 10.42.0.1/24)
├── nginx :80  ──proxy──▶  Node.js :3000
│     ├── /          →  player.html
│     ├── /board     →  board.html
│     ├── /host      →  host.html
│     └── /ws        →  WebSocket (game state)
└── systemd service (auto-starts on boot)
```

Game state is pushed to all clients via WebSocket on every change — the board, players, and host are always in sync in real time.
