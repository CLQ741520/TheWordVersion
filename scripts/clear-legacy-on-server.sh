#!/bin/bash
# 在线上服务器停服、清空 __legacy__ 旧数据、重启并验证
set -u
SERVER=root@8.134.124.64

ssh -o StrictHostKeyChecking=no "$SERVER" 'cd /data/the-word && \
  pm2 stop the-word >/dev/null 2>&1; echo "服务已停止"; \
  node scripts/clear-legacy-data.mjs --db data/word_app.db; CLEAR=$?; echo "clear_exit=$CLEAR"; \
  pm2 start the-word >/dev/null 2>&1; pm2 save >/dev/null 2>&1; sleep 6; \
  echo "--- pm2 ---"; pm2 list | grep the-word; \
  echo "--- port ---"; ss -lntp | grep 3001; \
  echo "--- health ---"; curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3001/api/health; \
  echo "--- data ---"; ls -lt data/ | head -4'
