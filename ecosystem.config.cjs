// 服务器 PM2 配置（低内存优化）
// 部署目录：/data/the-word
// 使用：pm2 startOrRestart ecosystem.config.cjs --update-env && pm2 save
module.exports = {
  apps: [
    {
      name: 'the-word',
      script: '/usr/bin/npx',
      args: 'tsx server/server.ts',
      cwd: '/data/the-word',
      interpreter: '/usr/bin/node',
      env: {
        NODE_ENV: 'production',
        // 低内存服务器：限制 V8 堆，避免整库/大文档解析时失控
        NODE_OPTIONS: '--max-old-space-size=384',
      },
      // RSS 超过阈值由 PM2 自动重启（与 V8 堆上限留出余量）
      max_memory_restart: '450M',
      min_uptime: '10s',
      max_restarts: 10,
      restart_delay: 4000,
    },
  ],
};
