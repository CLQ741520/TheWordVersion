#!/bin/bash
# 上传设备查询脚本并在线上运行（只读）
set -u
SERVER=root@8.134.124.64

scp -o StrictHostKeyChecking=no "D:/Test/Person/Word-app/scripts/list-devices.mjs" "$SERVER:/data/the-word/scripts/" || exit 1
ssh -o StrictHostKeyChecking=no "$SERVER" 'cd /data/the-word && node scripts/list-devices.mjs --db data/word_app.db'
