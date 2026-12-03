import fastify from 'fastify';

import type { SourceAdapter } from '../types';
import { createTestSiteAdapter } from './adapter';

// 06 §9：本地 Fastify 模拟平台，端口 0 随机分配。
// 内容为脱敏的虚构数据：不出现真实平台名、URL 或联系方式。
// 部分路由行为可通过返回的 state 对象在测试中切换（如会话状态）。
export interface TestSiteState {
  /** /session 是否显示已登录 */
  sessionOk: boolean;
  /** 详情页按订单号返回 403（ACCESS_RESTRICTED 场景） */
  forbiddenIds: string[];
  /** 详情页按订单号返回 500（SOURCE_UNAVAILABLE 场景） */
  serverErrorIds: string[];
  /** /session 返回验证码页面（CHALLENGE_DETECTED 场景） */
  challengeOnSession: boolean;
  /** 列表页 302 的目标，null 表示正常返回列表 */
  listRedirectTo: string | null;
}

export interface TestSite {
  readonly port: number;
  readonly url: string;
  readonly adapter: SourceAdapter;
  readonly state: TestSiteState;
  close(): Promise<void>;
}

export async function startTestSite(initial?: Partial<TestSiteState>): Promise<TestSite> {
  const state: TestSiteState = {
    sessionOk: true,
    forbiddenIds: [],
    serverErrorIds: [],
    challengeOnSession: false,
    listRedirectTo: null,
    ...initial,
  };
  const app = fastify({ logger: false, forceCloseConnections: true });

  app.get('/session', async (_request, reply) => {
    reply.type('text/html; charset=utf-8');
    if (state.challengeOnSession) {
      return `
<html><body>
  <div class="captcha-box">请完成验证码</div>
  <p>为保障账号安全，需先通过安全验证。</p>
</body></html>`;
    }
    return state.sessionOk
      ? '<html><body><div data-session="ok">已登录</div></body></html>'
      : '<html><body><div data-session="none">未登录</div></body></html>';
  });

  app.get('/login', async (_request, reply) => {
    reply.type('text/html; charset=utf-8');
    return `
<html><body>
  <h1>登录</h1>
  <form>
    <label>账号 <input name="account" /></label>
    <label>密码 <input name="password" type="password" /></label>
  </form>
</body></html>`;
  });

  app.get('/redirect-to-login', async (_request, reply) => {
    return reply.redirect('/login', 302);
  });

  app.get('/away', async (_request, reply) => {
    // 跳到本机另一个 host 名（localhost），可达但不在 allowedHosts（127.0.0.1）
    return reply.redirect(`http://localhost:${port}/landing`, 302);
  });

  app.get('/landing', async (_request, reply) => {
    reply.type('text/html; charset=utf-8');
    return '<html><body><p>其他站点页面</p></body></html>';
  });

  app.get('/list', async (_request, reply) => {
    if (state.listRedirectTo !== null) {
      return reply.redirect(state.listRedirectTo, 302);
    }
    reply.type('text/html; charset=utf-8');
    return `
<html><body>
  <ul data-test="list">
    <li data-test="item">
      <a data-test="item-link" href="/items/9001">进入详情</a>
      <span data-test="item-title">客户管理系统开发</span>
      <span data-test="item-budget">预算 5000-10000 元</span>
    </li>
    <li data-test="item">
      <a data-test="item-link" href="/items/9002">进入详情</a>
      <span data-test="item-title">办公自动化脚本</span>
    </li>
  </ul>
</body></html>`;
  });

  app.get('/empty-list', async (_request, reply) => {
    reply.type('text/html; charset=utf-8');
    return '<html><body><ul data-test="list"></ul></body></html>';
  });

  app.get('/items/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!/^\d+$/.test(id)) return reply.code(404).send('not found');
    if (state.forbiddenIds.includes(id)) return reply.code(403).send('forbidden');
    if (state.serverErrorIds.includes(id)) return reply.code(500).send('server error');
    reply.type('text/html; charset=utf-8');
    return `
<html><body>
  <h1 data-test="title">客户管理系统开发</h1>
  <div data-test="description">需要一套客户管理系统，包含客户录入与跟进记录。</div>
  <div data-test="budget">5000-10000</div>
  <div data-test="duration">30天</div>
  <div data-test="published">2026-11-20</div>
  <div data-test="content">功能需求：客户录入、跟进记录、报表导出。订单号 ${id}。</div>
  <script>var contactPhone = '13812345678'; var contactEmail = 'ops@example.com';</script>
</body></html>`;
  });

  app.get('/forbidden', async (_request, reply) => {
    return reply.code(403).send('<html><body>禁止访问</body></html>');
  });

  app.get('/server-error', async (_request, reply) => {
    return reply.code(500).send('<html><body>服务暂时不可用</body></html>');
  });

  app.get('/challenge', async (_request, reply) => {
    reply.type('text/html; charset=utf-8');
    return `
<html><body>
  <div class="captcha-box">请完成验证码</div>
  <p>为保障账号安全，需先通过安全验证。</p>
</body></html>`;
  });

  // afterListReady 钩子测试：点击期望 tab 后列表异步替换为过滤结果
  //（模拟 boss_zhipin 点击"兼职"期望 tab）
  app.get('/filter-list', async (_request, reply) => {
    reply.type('text/html; charset=utf-8');
    return `
<html><body>
  <div data-session="ok">已登录</div>
  <button data-test="expect-tab">兼职</button>
  <ul data-test="list">
    <li data-test="item">推荐岗位A</li>
  </ul>
  <script>
    document.querySelector('[data-test="expect-tab"]').addEventListener('click', function () {
      setTimeout(function () {
        document.querySelector('[data-test="list"]').innerHTML =
          '<li data-test="item">兼职岗位B</li>';
        document.querySelector('[data-test="expect-tab"]').classList.add('active');
      }, 100);
    });
  </script>
</body></html>`;
  });

  // SafeContext 页面交互测试：点击按钮后异步写入 window 状态并显示面板
  //（模拟 boss_zhipin 的"点击卡片 → 面板 + window._jobInfo"流程）
  app.get('/interact', async (_request, reply) => {
    reply.type('text/html; charset=utf-8');
    return `
<html><body>
  <button data-test="load-detail">加载详情</button>
  <script>
    document.querySelector('[data-test="load-detail"]').addEventListener('click', function () {
      setTimeout(function () {
        window.__detail = { ok: true };
        var panel = document.createElement('div');
        panel.setAttribute('data-test', 'panel');
        panel.setAttribute('style', 'min-height:10px');
        document.body.appendChild(panel);
      }, 100);
    });
  </script>
</body></html>`;
  });

  // 滚动加载测试：body 滚动接近底部时追加条目（模拟 boss_zhipin 列表）
  app.get('/infinite-list', async (_request, reply) => {
    reply.type('text/html; charset=utf-8');
    return `
<html><body style="height:3000px">
  <div data-session="ok">已登录</div>
  <ul data-test="list">
    <li data-test="item">条目1</li>
    <li data-test="item">条目2</li>
    <li data-test="item">条目3</li>
  </ul>
  <script>
    var next = 4;
    window.addEventListener('scroll', function () {
      if (window.innerHeight + window.scrollY >= document.body.scrollHeight - 50 && next <= 8) {
        var li = document.createElement('li');
        li.setAttribute('data-test', 'item');
        li.textContent = '条目' + next;
        document.querySelector('[data-test="list"]').appendChild(li);
        next += 1;
        document.body.style.height = (3000 + (next - 3) * 800) + 'px';
      }
    });
  </script>
</body></html>`;
  });

  // readySelector 测试：load 事件后 2 秒才渲染出目标元素
  app.get('/lazy', async (_request, reply) => {
    reply.type('text/html; charset=utf-8');
    return `
<html><body>
  <div id="container"></div>
  <script>
    setTimeout(function () {
      document.getElementById('container').setAttribute('data-test', 'lazy-ready');
    }, 2000);
  </script>
</body></html>`;
  });

  // 交互式详情采集测试：SPA 列表页——点击卡片不跳转，异步写入
  // window.__jobInfo 并显示面板（模拟 boss_zhipin 的点击 → _jobInfo 流程）
  app.get('/interact-list', async (_request, reply) => {
    reply.type('text/html; charset=utf-8');
    return `
<html><body>
  <div data-session="ok">已登录</div>
  <ul data-test="list">
    <li data-test="item"><a data-test="job-link-8001" href="/jobs/8001.html">Interactive 8001</a></li>
    <li data-test="item"><a data-test="job-link-8002" href="/jobs/8002.html">Interactive 8002</a></li>
  </ul>
  <script>
    document.querySelectorAll('[data-test^="job-link-"]').forEach(function (link) {
      link.addEventListener('click', function (event) {
        event.preventDefault();
        var id = event.currentTarget.getAttribute('data-test').replace('job-link-', '');
        setTimeout(function () {
          window.__jobInfo = {
            jobName: '模拟岗位' + id,
            salaryDesc: '7000-8000元/月',
            postDescription: '模拟描述' + id,
          };
          var panel = document.getElementById('detail-panel');
          if (panel !== null) panel.remove();
          panel = document.createElement('div');
          panel.setAttribute('id', 'detail-panel');
          panel.setAttribute('data-test', 'panel');
          panel.setAttribute('style', 'min-height:10px');
          document.body.appendChild(panel);
        }, 100);
      });
    });
  </script>
</body></html>`;
  });

  // 轮换列表页（2026-12-03）：每次 GET 返回不同 job id——模拟 boss_zhipin
  // 兼职 tab 这类"每次加载内容都轮换"的推荐流。用于暴露"列表阶段与详情
  // 阶段分离、详情阶段重新导航导致条目从 DOM 消失"的缺陷。
  let rotatingCounter = 100;
  app.get('/rotating-list', async (_request, reply) => {
    rotatingCounter += 1;
    const base = rotatingCounter * 10;
    reply.type('text/html; charset=utf-8');
    return `
<html><body>
  <div data-session="ok">已登录</div>
  <ul data-test="list">
    <li data-test="item"><a data-test="job-link-${base + 1}" href="/jobs/${base + 1}.html">轮换岗位${base + 1}</a></li>
    <li data-test="item"><a data-test="job-link-${base + 2}" href="/jobs/${base + 2}.html">轮换岗位${base + 2}</a></li>
  </ul>
  <script>
    document.querySelectorAll('[data-test^="job-link-"]').forEach(function (link) {
      link.addEventListener('click', function (event) {
        event.preventDefault();
        var id = event.currentTarget.getAttribute('data-test').replace('job-link-', '');
        setTimeout(function () {
          window.__jobInfo = {
            jobName: '模拟岗位' + id,
            salaryDesc: '7000-8000元/月',
            postDescription: '模拟描述' + id,
          };
        }, 30);
      });
    });
  </script>
</body></html>`;
  });

  // 安全验证跳转（2026-12-03）：点击卡片后跳转到"安全验证"页——模拟
  // boss_zhipin 风控在连续点击后弹验证（passport/zp/verify）。
  // collectDetail 必须识别并抛 CHALLENGE_DETECTED，而不是傻等超时。
  app.get('/app-verify-redirect', async (_request, reply) => {
    reply.type('text/html; charset=utf-8');
    return `
<html><body>
  <ul data-test="list">
    <li data-test="item"><a class="job-name" data-test="job-link-9001" href="/jobs/9001.html">验证跳转岗位</a></li>
  </ul>
  <script>
    document.querySelector('[data-test="job-link-9001"]').addEventListener('click', function (event) {
      event.preventDefault();
      setTimeout(function () { location.href = '/verify-page'; }, 50);
    });
  </script>
</body></html>`;
  });

  app.get('/verify-page', async (_request, reply) => {
    reply.type('text/html; charset=utf-8');
    return `
<html><body>
  <div class="captcha-box">安全验证</div>
  <p>为保障账号安全，需先通过安全验证。</p>
</body></html>`;
  });

  // 门控列表页（2026-12-03）：每次加载后前 3 次点击有效，之后的点击
  // 静默失效——模拟 boss_zhipin 在页面上注入安全检查后点击被屏蔽。
  // 用于暴露"点击连续超时应刷新页面重试"的需求。
  app.get('/gated-list', async (_request, reply) => {
    reply.type('text/html; charset=utf-8');
    return `
<html><body>
  <div data-session="ok">已登录</div>
  <ul data-test="list">
    <li data-test="item"><a class="job-name" data-test="job-link-7001" href="/jobs/7001.html">门控岗位7001</a></li>
    <li data-test="item"><a class="job-name" data-test="job-link-7002" href="/jobs/7002.html">门控岗位7002</a></li>
    <li data-test="item"><a class="job-name" data-test="job-link-7003" href="/jobs/7003.html">门控岗位7003</a></li>
    <li data-test="item"><a class="job-name" data-test="job-link-7004" href="/jobs/7004.html">门控岗位7004</a></li>
  </ul>
  <script>
    var clicksLeft = 3;
    document.querySelectorAll('[data-test^="job-link-"]').forEach(function (link) {
      link.addEventListener('click', function (event) {
        event.preventDefault();
        if (clicksLeft <= 0) return;
        clicksLeft -= 1;
        var id = event.currentTarget.getAttribute('data-test').replace('job-link-', '');
        setTimeout(function () {
          window.__jobInfo = { jobName: '模拟岗位' + id, salaryDesc: '7000-8000元/月' };
        }, 30);
      });
    });
  </script>
</body></html>`;
  });

  const address = await app.listen({ port: 0, host: '127.0.0.1' });
  const port = Number(new URL(address).port);
  return {
    port,
    url: `http://127.0.0.1:${port}`,
    adapter: createTestSiteAdapter(`http://127.0.0.1:${port}`),
    state,
    close: () => app.close(),
  };
}
