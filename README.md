# 管线巡检台

巡检班组沿管线路线记录隐患点，按区段核对巡检完成状态。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 管线区段 | `segment` | 管线区段 | 区段编号、起点桩号、终点桩号 |
| 巡检路线 | `patrol` | 巡检路线 | 路线名称、覆盖区段、巡检频次 |
| 隐患记录 | `finding` | 隐患记录 | 隐患类型、发现时刻、所在桩号 |
| 泄漏检测 | `leak` | 泄漏检测 | 检测方式、浓度读数、检测时刻 |
| 压力记录 | `pressure` | 压力记录 | 压力数值、记录桩号、记录时刻 |
| 腐蚀评估 | `corrosion` | 腐蚀评估 | 评估位置、腐蚀等级、检测方法 |
| 维修登记 | `repair` | 维修登记 | 维修编号、维修内容、下达时刻 |
| 阴极保护 | `cathodic` | 阴极保护 | 保护点位、电位读数、测量时刻 |
| 阀门台账 | `valve` | 阀门台账 | 阀门编号、开关状态、所在桩号 |
| 标志桩 | `marker` | 标志桩 | 桩号名称、桩体类型、埋设位置 |
| 穿越记录 | `crossing` | 穿越记录 | 穿越类型、穿越位置、防护措施 |
| 廊道巡查 | `rightofway` | 廊道巡查 | 巡查段落、侵占类型、发现时刻 |
| 涂层检测 | `coating` | 涂层检测 | 检测段落、涂层类型、破损程度 |
| 清管记录 | `pigging` | 清管记录 | 清管器编号、收发站名称、运行时刻 |
| 应急演练 | `drill` | 应急演练 | 演练主题、参与班组、演练日期 |
| 作业许可 | `permit` | 作业许可 | 许可编号、作业内容、有效期至 |
| 承包商日志 | `contractor` | 承包商日志 | 承包商名称、工作内容、施工日期 |
| 班组交接 | `turnover` | 班组交接 | 交班人员、接班人员、交接地点 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `pipeline-patrol:entries` 这一项，或调用 `resetModule(模块)`。

## 泄漏检测只读交班卡（复核摘录）

面向接班人的**可单独交付的有限摘录**，与完整工作台台账分离：

- 卡片入口：`/handover.html?station=北站`（也接受 `station=bei / BZ / north` 等写法，或 `?review=<复核编号>` 直开）；干净地址 `/handover` 会进入同一张卡。工作台泄漏检测页头部有「打开北站只读交班卡」，每行有「交付交班卡」，左侧导航有「泄漏交班卡（只读）」，首页静态入口条也有链接。
- 卡片只展示该次已交付检测的**复核编号、检测编号、检测方式、浓度读数、检测时刻、确认状态**；不渲染原始附注、负责人等个人信息，也不包含其他站点行。卡片没有任何确认/撤回/编辑控件，只读且不写 `pipeline-patrol:entries`。
- 交付动作（泄漏检测行的「交付交班卡」）把白名单快照写入 `pipeline-patrol:leak-handover`，复核编号形如 `FH-BZ-YYYYMMDD-001`；同一原件内容未变时重复交付编号不变。
- 接班人从卡片「前往隐患记录登记复核」进入 `/finding?review=<复核编号>`，复核编号预填到「登记编号」；登记后是**草稿**，在隐患行执行「提交确认」真实提交后才变为「待确认」。登记时引用的摘录会冻结到隐患行 `reviewSnapshot` 并写入 `pipeline-patrol:review-records`，之后原检测撤回或重新交付都不覆盖当时摘录，隐患行可用「查看当时摘录」回看。
- 冲突核对：卡片每次加载、收到跨窗口 `storage` 事件、页面重新可见或点击「重新核对」时，会用台账最新状态核对原检测；原检测在另一窗口被撤回（或原单消失）时，卡片显示「复核依据已失效」结论与原检测编号。隐患提交「提交确认/上报隐患」前也做同样核对，冲突时拦截流转并返回含原编号的中文结论，记录保持草稿。
- 体积约束：卡片是 `public/handover.html` + `public/handover.js` 的零依赖原生页面（不加载 Vue 工作台包）。可读主源在 `frontend/card/handover.js`，`npm run build:card` 用 esbuild 压缩到 `public/handover.js`（`npm run build` 的 `prebuild` 会自动执行，并在校验超过 8192 字节时失败）；当前产物同源 JS 解码体积约 6.5 KB。
- 领域规则与单测：`frontend/src/domain/handover.ts`、`frontend/src/data/handover-store.ts`、`frontend/tests/handover.test.ts`（`npm test` 全部通过）。端到端叙事验收脚本在仓外 `acceptance/e2e_narrative.py`（Playwright + 系统 Chromium，65 项断言）。
