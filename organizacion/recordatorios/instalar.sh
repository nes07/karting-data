#!/bin/zsh
# Deja el bot pasando a los :05 de cada hora y cada vez que se prende el Mac. Solo envía entre 9:00 y 22:00,
# y cada tarea se recuerda una vez, así que las pasadas extra no repiten mensajes.
# StartCalendarInterval y no StartInterval: este último no avanza mientras el Mac duerme.
# Para sacarlo: launchctl bootout gui/$(id -u)/cl.gkd.recordatorios
set -e
DIR="${0:A:h}"
PLIST="$HOME/Library/LaunchAgents/cl.gkd.recordatorios.plist"

cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>cl.gkd.recordatorios</string>
  <key>ProgramArguments</key>
  <array>
    <string>$(command -v node)</string>
    <string>$DIR/bot.js</string>
  </array>
  <key>WorkingDirectory</key><string>$DIR</string>
  <key>StartCalendarInterval</key>
  <dict><key>Minute</key><integer>5</integer></dict>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>$DIR/bot.log</string>
  <key>StandardErrorPath</key><string>$DIR/bot.log</string>
</dict>
</plist>
EOF

launchctl bootout "gui/$(id -u)/cl.gkd.recordatorios" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Instalado. Log: $DIR/bot.log"
