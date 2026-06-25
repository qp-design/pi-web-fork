// ============================================================
// PM2 进程管理配置
//
// 用法：
//   pm2 start ecosystem.config.cjs
//   pm2 status
//   pm2 logs pi-web
//   pm2 restart pi-web
//   pm2 save          # 保存进程列表，重启后自动恢复
//   pm2 startup       # 生成开机自启脚本
// ============================================================

const path = require("path");

module.exports = {
  apps: [
    {
      name: "pi-web",
      script: "node_modules/.bin/next",
      args: "start -p 30141",
      cwd: __dirname,

      // ------- 环境变量 -------
      env: {
        NODE_ENV: "production",
        PORT: "30141",
        HOSTNAME: "127.0.0.1", // 仅本地监听，由 nginx 反代

        // 自定义 pi 数据目录 → sessions/skills/models 统一存于此
        PI_CODING_AGENT_DIR: "/root/skill/.pi/agent",
      },

      // ------- 进程控制 -------
      instances: 1,                   // 单实例（pi 数据目录是共享的）
      exec_mode: "fork",
      autorestart: true,
      max_restarts: 10,
      restart_delay: 3000,            // 重启间隔 3s
      max_memory_restart: "1G",       // 内存超 1GB 自动重启

      // ------- 日志 -------
      out_file: path.join(__dirname, "logs/pm2-out.log"),
      error_file: path.join(__dirname, "logs/pm2-error.log"),
      log_date_format: "YYYY-MM-DD HH:mm:ss Z",
      merge_logs: true,

      // ------- 优雅关闭 -------
      kill_timeout: 10000,            // 10s 后强杀
      listen_timeout: 5000,
      wait_ready: true,
    },
  ],
};
