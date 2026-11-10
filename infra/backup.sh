#!/bin/sh
# Backup diário do banco (formato custom do pg_dump). Mantém os últimos 14 arquivos.
set -e
arquivo="/backups/bt_$(date +%F).dump"
pg_dump -Fc -f "$arquivo"
ls -1t /backups/bt_*.dump | tail -n +15 | while read -r antigo; do rm -f -- "$antigo"; done
echo "backup ok: $arquivo"
