// 必须最先引入：给 Chrome 91 / Safari 15 补运行时 API，Vue / Sentry / Monaco 都依赖它
import './polyfills';
import { createApp } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import './style.css';
import { initTelemetry } from './services/telemetry';

const app = createApp(App);

// 只上报程序异常、不含简历内容；未配置 DSN 或本地开发时不发送
initTelemetry(app);

app.use(createPinia()).mount('#app');
