# Physis Engine — 高中物理题专用物理引擎

面向高中物理题的理想化物理引擎 + 交互搭建演示网页。与通用刚体引擎(项目 `frontend/` 的 Rapier 路线)不同,本引擎把题目装置形式化为**约束流形上的分段解析运动 + 事件驱动的阶段切换**(混合动力系统),追求理想约束下的精确行为与可审计的能量账。

设计文档:`高中物理题物理引擎设计文档(1).md`;需求调研:`高中物理引擎调研报告.md`。

模块覆盖(调研报告优先级):**P0 全部**(质点运动学/类平抛/B 场圆周/组合场/一维碰撞/斜面/场区域)、**P1 全部**(万有引力与航天/竖直圆周绳杆模型/弹簧-物块/动量多过程/光的折射全反射)、**P2 全部**(电磁导轨单杆含容双杆/交变场/理想气体热学/直流电路与理想变压器)。P3(色散/波/原子)未做。

## 作为库调用

内核纯 TS、零 DOM 依赖;库入口 `src/index.ts`(力学引擎 `src/engine/` + 独立子系统 `src/optics/`、`src/thermal/`、`src/dcircuit/`、`src/transformer/`)。

```bash
npm run build:lib   # 产出 dist-lib/(单文件 ESM index.js + .d.ts)
```

```ts
import { simulate, compileScene, Engine, traceOptics, evalThermal, solveCircuit, evalTransmission } from 'physis-engine';

// 力学一键求解:DSL 进,结构化结果出
const r = simulate(dsl, { tMax: 12 });
r.outcome;                 // 'stick' | 'done' | 'timeout'
r.finalPos;                // 首个物体终态位置;r.objects 逐物体终态
r.records['rec:collision:a~b'];  // 事件记录(碰撞:碰前/碰后速度/耗热)
r.energy.relResidual;      // 能量守恒残差

// 独立子系统(纯函数,不进时间循环)
traceOptics(dsl.optics);   // 光线折线 + 界面事件 + 光程/时间
evalThermal(dsl.thermal);  // 状态序列 + 每过程 W/Q/ΔU + P-V 折线
solveCircuit(dsl.circuit); // 节点电压/支路电流/功率/电表读数
```

Node 可直接 `import './dist-lib/index.js'`;本地源码引用力学引擎:`import { simulate } from './Engine/src/engine'`。

## 快速开始

```bash
cd Engine
npm install
npm run dev      # http://localhost:5173
npm run test     # 108 个单元测试 + 基准题互校
npm run build    # tsc strict + vite build
```

## 演示网页用法

- **左侧元件栏**:直轨/斜面、圆弧、传送带、木板、滑块(每次点击新增一个物体;点轨道=链上,点空白=自由粒子)、电场区/磁场区(拖画,Shift 圆形)、弹簧(点两物体或物体+空白锚点)、轻绳(点两个链上物体)、摆(点自由粒子再点支点)、引力中心(单击)、导轨(拖画,杆=滑块放其上)、介质区(拖画,n 可改)、光源(点拖定方向)、电路支路(电阻/电源/电流表/电压表/电键,网格拖线)。
- **选中**:单击元件/物体,右侧面板改参数(μ、带速、半径、场强与波形(恒定/正弦/方波)、弹簧 k/L0/单向、绳滑轮与 L、摆 rope/rod、引力 M、导轨 B/L/R/C、碰撞对 e、介质 n、光源角度、电路参数与节点、热学过程链、变压器/输电参数)。Delete 删除(级联清理引用)。
- **顶栏**:播放/暂停(空格)、单步、重置(R)、倍速、速度矢量/轨迹开关(逐物体分色)、预设载入(30 个)、JSON 抽屉(查看/编辑/导入/导出)。
- **HUD**:逐物体状态监视、能量账(动能/势能/弹性势能/引力势能/各项耗热/电机功/场功/焦耳热/电容储能/守恒残差)、事件记录(碰撞/极值/绷紧/脱轨/顶底点/变轨/稳态……)、几何光学光程。
- 场景自动保存 localStorage;编译/求解错误中文横幅指出字段路径。调试句柄 `window.__physis`。

## 架构

```
src/engine/            力学内核,纯 TS 零 DOM 依赖
  types.ts             Vec2 / SimState / Component / EventProbe / VectorAdapter
  integrator.ts        RK4 + 半隐式欧拉(定步长,确定性)
  events.ts            事件引擎:符号监测 → 二分定位(落点严格在穿越前侧)→ 优先级跃迁 → 续积
  audit.ts             能量审计器
  engine.ts            主循环:时间池 + 定步长 H=2e-4 s + 步末审计
  segments.ts          线段/圆弧/导轨运动学(s → pos/tangent/normal)
  chain.ts             轨道链:端点邻接建链,全局弧长坐标
  forces.ts            重力投影 / 支持力 / 库仑摩擦(方向是体制变量 σ)
  stack.ts             板块耦合:滑动/共速/整体三段
  projectile.ts        脱轨抛体
  fields.ts            匀强场区域(E/B,可时变):有向距离 + 场力 + 边界穿越探针
  solver.ts            小矩阵高斯消元(约束张力/电路代数环共用,§7.4)
  collision.ts         一维碰撞:解析冲量(e∈[0,1])、粘连 lock 体制、同链自动配对
  spring.ts            弹簧:胡克力(双向/pullOnly/pushOnly)、极值考点
  rope.ts              轻绳滑轮:张力线性求解、松↔紧事件、绷紧冲量
  pendulum.ts          单摆/竖直圆周绳杆模型:精确 ODE、松弛↔绷紧、临界条件
  gravity.ts           万有引力:中心力场/pairwise 双星、变轨冲量 kicks
  circuit.ts           电磁导轨电路:单回路 KVL、含容状态、纯 C 代数环联立
  dsl.ts               DSL 类型 + 中文报错校验(全部节)
  compile/             编译层(动态布局多物体)
    layout.ts          状态向量布局表(每物体 3+3 槽,aux 殿后)
    init.ts            每物体建链/初始体制/σ
    rhs.ts             体制右端分派(力叠加入口)
    probes.ts          事件探针工厂(局部重编译)
    energy.ts          world 元件能量账
    ctx.ts/derive.ts   共享上下文 / 派生位形
src/optics/            几何光学子系统(独立):折射/全反射/光程,traceOptics
src/thermal/           热学子系统(独立):四过程 W/Q/ΔU/P-V,evalThermal
src/dcircuit/          直流电路子系统(独立):迷你 MNA,solveCircuit
src/transformer/       理想变压器/远距输电:evalTransformer / evalTransmission
src/ui/                演示网页(vanilla TS,无框架)
src/index.ts           库总入口
```

### 关键设计(踩过的坑)

- **体制内 rhs 必须光滑**:摩擦等不连续力写成 `sign(v)` 会被 RK4 各阶段平均成数值极限环。摩擦方向存为体制变量 σ(`regime:sigma:<id>`),只在事件跃迁时翻转;**方波交变场同理**:幅值是每段恒定的体制因子,由「下一翻转时刻」调度,事件只推进调度值。
- **事件定位必须落在穿越前侧**(`locateEvent` 返回 `lo`):落点越过边界会让回退重积的 RK4 末阶段混入新体制的力(权重 1/6),在接缝处泄漏能量。
- **跃迁后必须防同一事件重触**(否则续积轮次反复触发直至齐诺上限):接缝/考点探针用绝对吸附(`q = jq + sign(v)·1e-12`);场边界用相对吸附(`d = v·2e-9+1e-12`,须盖过二分容差);定时事件(kick/方波翻转)用「消费后推进调度值」;纯记录探针(弹簧极值)用偏置机制(g 减去落点值使步首 g≡0)。
- **同时事件的方向判定用 ∇sd·v,不用位置符号**:出 E 区 = 进 B 区这类同时事件共享同一位置,先执行的兄弟探针吸附后,后执行者看到的位置已在界后;速度不被吸附影响,判定稳健。
- **锐边界匀强场无位置势能**:力场全局非保守,功率积进 `work:field` 槽位,能量账以 −WF 入账;变轨冲量同法(`work:kick`,−W 入账)。
- **洛伦兹力用 RK4 而非解析圆弧**:ωH ≤ 1e-3 时 RK4 每步相对能量误差 O((ωH)⁵),编译器对 B 场/弹簧/摆/轨道角速度自动收紧 H 满足此式。
- **碰撞/绷紧是解析冲量不是数值积分**:恢复系数公式直接改写速度,动能损失入 `heat:collision`/`heat:ropeSnap` 槽,账闭合;e=0 粘连为组合体体制(lockSlide/lockFlight,公共加速度 ΣF/Σm)。
- **约束张力与电路代数环共用一台线性求解器**(solver.ts):绳 [a_a, a_b, T]、纯 C 导轨 [a_i…, I] 同炉,设计文档 §7.4 的最优雅副产品。
- **落地 = 完全非弹性碰撞**:动能计入 `heat:land`,账闭合。

## DSL 概览

```jsonc
{
  "env": { "g": 10, "ground": 0 },
  "objects": [{ "id": "a", "m": 1, "q": 1, "gravity": false }],   // 多物体;q 电荷;gravity:false=不计重力
  "structures": [
    { "type": "track", "id": "AB", "from": [0, 0], "to": [1, 0], "mu": 0 },
    { "type": "arc", "id": "BCD", "center": [1.4, 0], "r": 0.4, "mode": "pipe" },  // pipe/inner/outer
    { "type": "conveyor", "id": "EF", "from": [2.8, 0], "to": [3.3, 0], "mu": 0.4, "belt": -3 },
    { "type": "rails", "id": "RL", "from": [0, 0], "to": [5, 0], "mu": 0, "B": 1, "L": 1,
      "circuit": { "R": 1 } }                                       // {R}/{C}/{R,C};R 缺省=0 → 纯 C 代数环
  ],
  "fields": [{ "type": "field", "id": "Bb", "kind": "B", "region": { "shape": "rect", "x0": 1, "y0": -3, "x1": 5, "y1": 3 },
               "B": 0.5, "time": { "kind": "square", "period": 2, "duty": 0.5 } }],  // time 可选:sine/square
  "couplings": [{ "type": "stack", "top": "a", "bottom": "bd", "mu": 0.4, "ground": { "mu": 0.1 },
                  "boardLength": 0.6, "boardAt": [3.6, 0] }],       // ≤1 组
  "collisions": [{ "a": "a", "b": "b", "e": 0.5 }],                 // e∈[0,1];同链滑块自动配对(e=1)
  "springs": [{ "id": "sp", "a": "a", "anchor": [0, 0], "k": 50, "L0": 0.5, "oneWay": "pushOnly" }],
  "ropes": [{ "id": "r1", "a": "a", "b": "b", "pulleyA": [0, 10], "pulleyB": [2, 10], "L": 12 }],
  "pendulums": [{ "id": "p1", "obj": "ball", "pivot": [0, 3], "L": 1, "kind": "rope" }],  // rope/rod
  "gravity": { "G": 1, "centers": [{ "pos": [0, 0], "M": 10 }], "pairwise": false },
  "kicks": [{ "obj": "sat", "t": 1.5, "dv": [0.2, 0] }],            // 变轨冲量
  "init": [{ "obj": "a", "on": "AB", "s": 0, "v": 3 },              // 链上
           { "obj": "p", "at": [0.2, 0], "vel": [0.5, 0] }]         // 自由(每物体一条)
}
```

**独立子系统节**(可与力学共存,也可独立成场景——此时 objects/structures/init 可缺省):

```jsonc
{
  "optics": { "media": [{ "id": "g", "region": { "shape": "rect", "x0": 0, "y0": -1, "x1": 2, "y1": 1 }, "n": 1.5 }],
              "rays": [{ "from": [-1, 0.5], "angle": 0.2, "maxDepth": 20 }] },
  "thermal": { "gas": { "n": 1, "gamma": 1.4 }, "initial": { "P": 100000, "V": 0.01 },
               "processes": [{ "kind": "isothermal", "V": 0.02 }, { "kind": "adiabatic", "V": 0.01 }] },
  "circuit": { "branches": [{ "id": "E", "kind": "source", "from": "gnd", "to": "a", "emf": 6, "r": 1 },
                            { "id": "R1", "kind": "R", "from": "a", "to": "gnd", "R": 5 }] },
  "transformer": { "U1": 220, "n1": 100, "n2": 50, "load": 10, "f": 50 },
  "transmission": { "U": 220, "nUp": [1, 10], "lineR": 5, "nDown": [10, 1], "load": 20 }
}
```

端点相距 ≤ 1 mm 的结构自动拼接成链;段间平滑连接只传速率(无能量损失)。

## 基准校验(全部通过,`npm run test`,20 个测试文件 / 108 个用例)

| 基准 | 模拟值 | 解析值 |
|---|---|---|
| 湖州题 Ep=0.9 J 管道顶点 | v = 1.000 m/s,N = −1.500 N | 1.00 m/s,1.50 N |
| 湖州题 Ep=1.6 J 木板位移 | 0.3333 m(共速 0.6667 m/s) | 1/3 m(2/3 m/s) |
| 斜面停点/下滑返回 | 停点 = v₀²/2a;速率比 √((sinθ−μcosθ)/(sinθ+μcosθ)) | ✓(rel < 1e-3) |
| 外轨脱轨 | 脱离点 sinφ = 0.6667 | 2/3 |
| 类平抛(E 场) | 偏转 y = ½(qE/m)t² | ✓(abs < 1e-6) |
| B 场圆周 | r = mv/qB、T = 2πm/(qB) 整周期回原点 | ✓(位置 < 1e-4) |
| 速度选择器 | v = E/B 匀速直线,横向偏移 0 | ✓(< 1e-12) |
| 组合场 E→B | 出区 v² = v₀²+2qEd/m;边界同时事件各有记录 | ✓ |
| 弹性碰撞 | 等质量速度交换;ΔE = 0 | 解析公式(< 1e-9) |
| 完全非弹性 | v = m₁v₁/(m₁+m₂);ΔE = m₁m₂v²/2(m₁+m₂);粘连共速 | ✓ |
| 级联碰撞 | 牛顿摆 1→2→3 顺序与终速 | ✓ |
| 弹簧振子 | T = 2π√(m/k)(整周期,rel < 1e-9);vmax = Aω | ✓ |
| 弹簧类碰撞(pushOnly) | 最大压缩共速 m₁v₁/(m₁+m₂);恢复后 = 弹性公式 | ✓ |
| 阿特伍德机 | a = (m₂−m₁)g/(m₁+m₂) = 10/3;T = 2m₁m₂g/(m₁+m₂) = 40/3 | ✓(< 1e-9) |
| 绳绷紧冲量 | 动量守恒;耗热解析值入账 | ✓ |
| 单摆 | 小角周期 vs 2π√(L/g)(rel < 5e-4);120° 大振幅 vs 椭圆积分 AGM(rel 1e-10) | ✓ |
| 竖直圆周绳模型 | v₀ = √(5gL)·1.01 过顶(T>0);×0.99 顶点前松弛(松弛角解析对照) | ✓ |
| 杆模型 | v₀ = √(4gL)·1.01 以 v>0 过顶;T<0 杆推 | ✓ |
| 圆轨道卫星 | v = √(GM/r),整周期回原点(误差 < 1e-12 m) | ✓ |
| 椭圆轨道 | 能量/角动量守恒;开普勒 T²∝r³(两轨道比值一致) | ✓ |
| 卫星变轨 | kick 后新椭圆 a' = −GM/2ε',周期回归 | ✓ |
| 双星 | m₁r₁ = m₂r₂,同 ω,质心不动 | ✓ |
| 单杆导轨(纯 R) | τ = mR/B²L²;q = BLΔx/R;焦耳热 = ΔKE | ✓(< 1e-6) |
| 单杆导轨(恒力) | 收尾 v_m = FR/B²L² = 5 | ✓ |
| 单杆含容(R=0) | 匀加速 a = F/(m+B²L²C) = 2.5;无焦耳热 | ✓ |
| 双杆共速 | v_共 = 动量守恒值;热 = ΔKE;qpass 对照 | ✓ |
| 交变场 | 正弦 v(t) 解析对照(abs < 1e-6);方波分段线性精确对齐翻转时刻 | ✓ |
| 光的折射/全反射 | sinθ₁/sinθ₂ = n 逐位一致;临界角掠射;平行砖侧移 d;光路可逆 | ✓ |
| 理想气体四过程 | W/Q/ΔU 解析对照;类卡诺循环 ΣW=ΣQ、ΣΔU≈0(~1e-16) | ✓ |
| 直流电路 | 串并联分压分流;路端电压 ε−Ir;理想电表效应;电键开合 | ✓(< 1e-9) |
| 理想变压器/输电 | U₁/U₂ = n₁/n₂、P 守恒;线损 I²R;η = 2000/2005;升压降损对照 | ✓ |
| 能量账 | 力学场景守恒残差 < 1e-5(多数 < 1e-9) | — |
| 确定性 | 同场景两次运行逐位一致(各模块一条断言) | — |

## 路线图

- ~~M1 内核~~(轨道/圆弧/传送带/板块/事件引擎/能量审计)
- ~~M2 场系统~~(匀强 E/B、边界穿越、自适应步长)
- ~~M3 耦合件~~(多物体动态布局、一维碰撞、弹簧、轻绳滑轮、统一线性求解器、摆/竖直圆周)
- ~~M4 电磁学~~(导轨单杆/含容/双杆、单回路电路)+ 引力航天 + 交变场 + 光学/热学/直流电路/变压器子系统
- **M5 产品层**(待做):时间轴回放、考点自动标注、题库接入;P3(色散/波/原子)

## 当前限制

- 板块耦合(stack)仍单例:1 组、须接链终点端、水平、板面与地面同高;未泛化到多板/斜板。
- 碰撞:混合体制(一方脱链)与 comoving 不响应;lockSlide 在圆弧段的支持力按当前位置逐段算(直线段精确)。
- 绳:两端须为链上物体、全链光滑且与滑轮共线(编译校验);端点脱链后绳失效。
- 摆:物体用自由初始化,不进轨道链/板块;摆圆穿地编译报错。
- 万有引力:只作用 flight 体制;不处理中心碰撞(r→0 奇点跳过)。
- 导轨:每导轨 ≤2 杆;B 时变只调制洛伦兹力,不建模感应电场。
- 电路:MNA 不含电感/交流稳态;变压器/输电为有效值代数模板。
- 光学:不含色散(n 与波长无关)与波动效应;反射只在全反射时发生(无镜面元件)。
- UI:导轨 kicks、热学子视图拖拽缩放等仅 JSON/面板;并联支路画布重叠绘制(读数正确)。
