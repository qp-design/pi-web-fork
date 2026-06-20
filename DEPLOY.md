# pi-web 生产部署指南

## 概览

| 组件 | 技术 | 端口 |
|------|------|------|
| 应用 | Next.js 16 (App Router) | `30141`（仅监听 127.0.0.1） |
| 反向代理 | Nginx 1.24+ | `80` → `443` |
| 进程管理 | PM2 | — |
| SSL | Let's Encrypt (certbot) | — |

## 前置条件

- **服务器**：Linux (Ubuntu 22.04+ / Debian 12+ / CentOS 8+)
- **Node.js**：≥ 20.x
- **包管理器**：npm / yarn / pnpm
- **Nginx**：≥ 1.24
- **PM2**：`npm i -g pm2`
- **域名**：已解析到服务器 IP

---

## 一、服务器环境初始化

```bash
# 1. 安装 Node.js 20+
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs

# 2. 安装 PM2
sudo npm i -g pm2

# 3. 安装 Nginx
sudo apt install -y nginx

# 4. 安装 certbot（SSL）
sudo apt install -y certbot python3-certbot-nginx

# 5. 创建项目目录
sudo mkdir -p /opt/pi-web /var/www/pi-web
sudo chown -R $USER:$USER /opt/pi-web /var/www/pi-web
```

---

## 二、部署应用

```bash
# 1. 拉取代码 / 上传到服务器
cd /opt/pi-web
git clone <你的仓库> .   # 或 rsync/scp 上传

# 2. 安装依赖
npm ci --omit=dev

# 3. 构建（如果源码部署）
npm run build

# 4. 创建日志目录
mkdir -p logs

# 5. 确保 pi 数据目录存在
mkdir -p ~/.pi/agent/sessions
```

---

## 三、配置 Nginx

```bash
# 1. 复制配置文件
sudo cp nginx/pi-web.conf /etc/nginx/sites-available/pi-web

# 2. 修改配置中的占位符
sudo sed -i 's/YOUR_DOMAIN/你的域名/g' /etc/nginx/sites-available/pi-web
sudo sed -i 's|/path/to/pi-web|/opt/pi-web|g' /etc/nginx/sites-available/pi-web

# 3. 启用站点
sudo ln -s /etc/nginx/sites-available/pi-web /etc/nginx/sites-enabled/
sudo nginx -t          # 测试配置
sudo systemctl reload nginx
```

---

## 四、申请 SSL 证书

```bash
# 确保 HTTP (80) 端口已开放，然后运行：
sudo certbot --nginx -d 你的域名

# 设置自动续期
sudo certbot renew --dry-run    # 测试
# certbot 自带 systemd timer，无需额外配置
```

---

## 五、启动应用

```bash
cd /opt/pi-web

# 启动 PM2
pm2 start ecosystem.config.cjs

# 查看状态
pm2 status

# 查看日志
pm2 logs pi-web

# 设置开机自启
pm2 save
pm2 startup   # 按提示执行输出的命令
```

---

## 六、防火墙配置

```bash
sudo ufw allow 22/tcp     # SSH
sudo ufw allow 80/tcp     # HTTP
sudo ufw allow 443/tcp    # HTTPS
sudo ufw enable
sudo ufw status
```

---

## 七、验证

```bash
# 1. 本地健康检查
curl http://127.0.0.1:30141/api/home
# → {"home":"/root"}

# 2. HTTPS 访问
curl -I https://你的域名
# → HTTP/2 200

# 3. 浏览器打开
open https://你的域名
```

---

## 八、日常运维

```bash
pm2 status              # 查看进程
pm2 logs pi-web --lines 50  # 查看日志
pm2 restart pi-web      # 重启
pm2 stop pi-web         # 停止

# 更新代码后
git pull
npm ci --omit=dev
npm run build
pm2 restart pi-web
```

---

## 九、监控建议

| 层面 | 工具 |
|------|------|
| 进程监控 | `pm2 monit` / `pm2 plus` |
| Nginx 日志 | `tail -f /var/log/nginx/pi-web.access.log` |
| 服务可用性 | UptimeRobot / Grafana + Prometheus |
| 磁盘空间 | `df -h ~/.pi/agent/sessions`（会话文件会增长） |

---

## 十、安全加固（可选）

```bash
# 1. 用非 root 用户运行
sudo useradd -r -s /bin/false piweb
sudo chown -R piweb:piweb /opt/pi-web

# 2. 在 ecosystem.config.cjs 中修改 user
#    user: "piweb"

# 3. Nginx 限制请求频率
#    在 server 块中加入：
#    limit_req_zone $binary_remote_addr zone=api:10m rate=10r/s;
#    limit_req zone=api burst=20 nodelay;
```
