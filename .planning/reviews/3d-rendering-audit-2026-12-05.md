# Physis 3D 渲染模型审计报告

- **日期**: 2026-12-05
- **范围**: `frontend/src` 3D 渲染层（Scene3D、EntityRenderer、程序化几何、材质/光照/后处理、辅助可视化、约束渲染器、React/R3F 反应性）
- **方法**: 9 维度并行审计 → 合并去重 → 完整性批评 → 补审 → 对抗式验证（critical/high 双视角）
- **技术栈**: three 0.174 / @react-three/fiber 9.1 / @react-three/drei 10.7 / @react-three/postprocessing 3.0 / @react-three/rapier 2.2 / zustand 5

## 统计

| 指标 | 数值 |
|---|---|
| 原始发现 | 67 |
| 合并后 | 18 |
| 补审发现 | 16 |
| 去重后唯一发现 | 18 |
| 进入对抗验证 | 14 |
| CONFIRMED | 6 |
| PARTIAL | 8 |
| REFUTED | 0 |
| 低优先级未验证 | 4 |

## 结论摘要

1. **最严重的问题不是多边形数量，而是生命周期与语义错误**：弹簧关节在预设/导入冷加载时根本不会创建（critical）；选中描边 Outlines 挂错层级导致全部形状的高亮从未渲染；力矢量箭头按数组下标复用导致物理读数错误；车削空心轮廓被凸包填实；指针交互链在触摸/高回报率设备上落点错误。
2. **性能瓶颈集中在“每帧重建 + 从不释放 + 整树重渲染”**：SpringRenderer 每帧 dispose/重建 TubeGeometry；程序化几何与 ShaderMaterial 从不 dispose；任一实体变更都重渲染整棵 3D 树；后处理 ACES 被覆盖、Bloom 阈值高于所有自发光亮度、2048² 阴影每帧渲染但地面无接收者。
3. **Sci-fi Lab 视觉承诺尚未真正落地**：emissiveIntensity=0.35 低于 Bloom luminanceThreshold=1，辉光不会触发；预览 Canvas 与主场景色调不一致；材质/形状/主题缺少统一抽象。
4. **交互与无障碍缺口**：空白点击取消选中被隐形平面吞掉、实体上限静默失败、约束点击目标仅 3-7px、电荷正负仅靠红蓝、无 reduced-motion 支持。

## 建议实施批次

### Batch A — 正确性急救（建议先做）

| 顺序 | 问题 | 严重度 | 工作量 | 预期收益 |
|---|---|---|---|---|
| A1 | 弹簧关节 ref 竞态 + 参数变更不重建 | critical | M | 修复 2 个核心预设静默失效、所有弹簧/绳长编辑无效 |
| A2 | Outlines 移到持有 geometry 的 mesh | high | S | 恢复全部形状的选中高亮 |
| A3 | 力矢量按类型池化，移除下标复用 | high | M | 修复物理读数错误与幽灵箭头 |
| A4 | 车削空心轮廓保留孔洞语义 | high | L | 环/套筒/花瓶的视觉与碰撞恢复正确 |
| A5 | 指针交互链（ghost raycast/旧命中点/空白平面/上限反馈） | high | M | 触摸放置可用、空白取消选中可靠 |

### Batch B — 渲染性能与视觉基线

| 顺序 | 问题 | 严重度 | 工作量 | 预期收益 |
|---|---|---|---|---|
| B1 | SpringRenderer 每帧重建 TubeGeometry + 初始几何泄漏 | high | M | 消除约束数量增加后的首要瓶颈 |
| B2 | 后处理 ACES/Bloom/MSAA/DPR 配置 | high | M | 让 Sci-fi Lab 辉光真正生效并降低填充率成本 |
| B3 | 阴影地面接收者、范围、normalBias | high | M | 阴影可见、范围匹配场景 |
| B4 | 整树重渲染（context memo + EntityRenderer memo + 拆层） | high | M | 交互期帧率与实体数解耦 |
| B5 | 轨迹暂停/重置/可见性语义 | high | M | 恢复“暂停查看轨迹”的核心用途 |
| B6 | 几何/ShaderMaterial dispose | medium | S | 阻止编辑/切换场景时的显存单调增长 |
| B7 | Canvas 生命周期（暂停/隐藏/弹窗/上下文丢失） | medium | M | 降低空闲 GPU 占用与移动端发热 |
| B8 | arc/doubleArc 视觉与碰撞同源 | medium | M | 消除 8.6-10cm 的接触面偏差 |

### Batch C — 一致性、无障碍与架构

| 顺序 | 问题 | 严重度 | 工作量 | 预期收益 |
|---|---|---|---|---|
| C1 | 快照/导出 trail/vector 开关 + 组件级 schema 校验 | medium | M | 保存/加载保真，损坏实体不再静默消失 |
| C2 | CameraFitter 按包围盒/宽高比取景 | high* | M | 预设与宽场景不再被裁切 |
| C3 | 传送带负速/暂停/实例化 | high* | M | 方向指示正确、暂停不空转、减少 draw call |
| C4 | 形状/材质/主题统一抽象 + IBL | medium* | L | 新形状/新主题改动点收敛，预览与落地一致 |
| C5 | 3D 无障碍（对比度/正负号/点击目标/reduced-motion/hover） | medium* | M | 色觉障碍与低视力用户可用，符合 ui-ux-pro-max 基线 |

> \* 标记为未进入对抗验证的低优先级发现（按严重度截断），实施前建议先做一次快速代码复核或运行时确认。

## 完整发现

### CONFIRMED（证据与问题均核实）

### C1. [CRITICAL] 弹簧关节创建存在 ref 竞态且参数变更不重建：预设/导入场景静默无弹簧，滑杆只改视觉

- **类别**: correctness
- **工作量**: M
- **状态**: CONFIRMED
- **涉及文件**: `frontend/src/components/SpringRenderer.tsx`、`frontend/src/components/EntityRenderer.tsx`、`frontend/src/components/FixedJointRenderer.tsx`、`frontend/src/components/SceneLoader.tsx`、`frontend/src/components/PropertyPanel.tsx`

**证据**

```text
SpringRenderer.tsx:78-79 在 render 阶段 getRef(entityAId/BId)，而注册表只在 EntityRenderer.tsx:41-44 的 useEffect 写入；同一 commit 内 render 先于全部 effect，同批挂载的弹簧必然拿到 undefined，只能用 dummyRef 兜底（SpringRenderer.tsx:87-90）。@react-three/rapier 2.2 的 useImpulseJoint 只在挂载时执行一次且依赖为 []（node_modules/@react-three/rapier/dist/react-three-rapier.esm.js:1716-1733），body 为空时不创建且永不重试；SceneLoader.tsx:306-359 同步批处理先 addEntity(body) 再 addEntity(constraint)，spring-oscillator.json 正是含 spring 的预设。FixedJointRenderer.tsx:24-57 已用 useImpulseJointWhenReady 修复同一竞态，SpringRenderer 未复用。另 stiffness/restLength/damping 只在 joint 创建时使用（SpringRenderer.tsx:88-98），Rapier 0.19.2 的 SpringImpulseJoint 无 setter（node_modules/@dimforge/rapier3d-compat/dynamics/impulse_joint.d.ts:161-163），PropertyPanel.tsx:451-479/494-502 的编辑不触发组件 remount。
```

**影响**

首次加载 spring-oscillator/double-spring 预设或导入含弹簧场景后，Rapier 中没有弹簧关节，两端物体自由落体/互不作用，可视化还会退回 (0,0,0)-(0,-restLength,0) 的假位置；拖动刚度/原长/阻尼/绳长滑杆后物理行为保持旧值，UI 与模拟不一致且无法恢复。

**修复方案**

修正版修复：(1) 新建共享 hook useJointWhenReady(entityAId, entityBId, signature, build)，在 useFrame 或 useBeforePhysicsStep 内每帧通过 useRigidBodyRefRegistry().getRef(entityAId/entityBId) 重新取两端 ref（注册表是普通 ref Map，不会触发 re-render，不能只捕获 render 时的 ref）；两端 .current 均存在且 jointRef.current 为空时 world.createImpulseJoint(build(rapier), a, b, true)，卸载时先 world.getImpulseJoint(handle) 判活再 world.removeImpulseJoint(joint, true)。（仅把 FixedJointRenderer.tsx 现有 hook 原样提到 SpringRenderer 并传入 render 时 ref 还不够：冷加载首帧同样拿到 undefined，只会等下一次 re-render 才补建。）(2) 参数变化重建：把创建 joint 的纯逻辑子组件用 key={signature} 强制重挂，signature 覆盖 spring 的 stiffness/restLength/damping、rope 的 length，以及 fixed/revolute/spherical 的 anchorA/anchorB/frameB/axisA；重挂时旧组件 cleanup 删除旧 joint，新组件在 refs 已注册的暂停态立即重建。不要把 key 放在整个 SpringRenderer 上，否则每次滑杆输入都会重建 TubeGeometry 与 mesh；滑杆已限定暂停态可编辑，重建不会插入物理步中间。(3) SpringRenderer 的 useFrame 改为每帧重新 getRef 取活体 ref 画 helix，消除首次挂载时 tube 停在原点假位置、直到 re-render 才跳到物体上的问题；并删除 dummyRef 兜底与 useSpringJoint 调用。(4) Fixed/Rope 统一改走同一 hook，顺带修复 rope length（及未来若开放的关节锚点）编辑不生效；createImpulseJoint 的 wakeUp=true 会唤醒休眠体，重建逻辑无回归风险。

<details><summary>验证记录（点击展开）</summary>

> 逐行核实后主要证据全部成立。(1) SpringRenderer.tsx:78-79 在 render 阶段调用 getRef，而注册表由 EntityRenderer.tsx:41-44 的 useEffect 才写入，RigidBody 的 ref.current 也是 @react-three/rapier 内部 useImperativeInstance 的 useEffect 创建；同一 commit 内 render 先于所有 passive effect，因此同批挂载时 getRef 必为 undefined，只能传 dummyRef（SpringRenderer.tsx:87-98）。(2) SceneLoader.tsx:306-359 在 await 之后同步执行两个 addEntity 循环（先非约束、后约束），React 18/19 自动批处理把它们合并为一次 render；PresetSelector.tsx:126-148 和 MenuBar 导入都走 loadSceneWithConfirm，spring-oscillator.json（stiffness 150/restLength 3.0/damping 0.2）与 double-spring.json（4 个 spring）确实含弹簧，冷加载路径成立。(3) 已核实安装版本 @react-three/rapier 2.2.0 的 useImpulseJoint（dist/react-three-rapier.esm.js:1716-1735）：useImperativeInstance 的 effect 依赖 [getInstance]，而 getInstance=useCallback(createFn, [])，只执行一次；createFn 中 body1.current && body2.current 为假则返回 undefined 且永不重试。dummyRef.current 恒为 null，因此 joint 永不创建；即使 SpringRenderer 之后因选中/播放 re-render 拿到真实 ref，effect 也不会再跑。(4) 参数侧：stiffness/restLength/damping 只在创建时使用；Rapier 0.19.2 的 SpringImpulseJoint 为空类（impulse_joint.d.ts:161-162），基类仅有 anchor/contacts setter，无刚度/原长/阻尼 setter；PropertyPanel.tsx:451-479/494-502 的 updateComponent 只替换组件对象，Scene3D 以 key={id} 分发，SpringRenderer 不会重挂，故滑杆编辑不作用于物理。滑杆虽在运行时禁用（PropertyPanel.tsx:289 disabled=isRunning），暂停编辑后播放仍使用旧 joint 或根本没有 joint。次要瑕疵：(a) useFrame 的兜底坐标实际是 (0,0,0)-(0,0,-restLength)（SpringRenderer.tsx:118-119），finding 写成 (0,-restLength,0) 方向有误；(b) FixedJointRenderer.tsx:34-57 的 useImpulseJointWhenReady 接收的是 render 时捕获的 ref，对同一冷加载批次同样先拿到 undefined，要等后续 re-render 才恢复，并非完整修复——共享 hook 必须在帧回调内重新 getRef 才可靠；(c) 可视化假位置只持续到任意一次 re-render（如点击播放），之后 tube 会跟随两体位置，但 joint 仍不存在，问题更隐蔽。另：交互式（两端物体已挂载后）创建弹簧时 getRef 能拿到已注册 ref，joint 可正常创建，故影响范围确实是预设/导入冷加载与既有 joint 的参数编辑。总体问题真实且对预设冷加载是确定性失败而非偶发竞态，静态证据足以定论。
>
> 逐行核实，evidence 引用全部属实。(1) SpringRenderer.tsx:78-79 在 render 阶段调用 getRef，而注册表由 Scene3D.tsx:212-223 的 useRef Map 承载、只在 EntityRenderer.tsx:41-44 的 useEffect 写入；React 先 render 后 effect，预设加载时 body 与 spring 经 SceneLoader.tsx:306-359 在同一同步批（React 19 自动批处理 + useSyncExternalStore SyncLane microtask 合并）内加入，同一 commit 挂载，SpringRenderer 首渲染 getRef 必为 undefined，只能传 dummyRef。(2) @react-three/rapier 2.2.0 dist/react-three-rapier.esm.js:1716-1733 的 useImpulseJoint 用 useImperativeInstance(..., []) + useEffect([getInstance])，只执行一次；dummyRef.current 为 null 时工厂返回 undefined 且永不重试，即使之后 re-render 传入了真实 ref，deps 为空也不会重建。(3) spring-oscillator.json 含 1 根 spring、double-spring.json 含 4 根 spring，PresetSelector.tsx:148 与 MenuBar/App 的导入都走 loadSceneWithConfirm，问题路径真实。(4) FixedJointRenderer.tsx:34-57 确实已有 useFrame 重试实现，SpringRenderer 未复用。(5) rapier3d-compat 0.19.2 的 SpringImpulseJoint 为空类（impulse_joint.d.ts:161-162），ImpulseJoint/ImpulseJointSet 均无 stiffness/restLength/damping setter，参数只在 JointData.spring 创建时生效；PropertyPanel.tsx:451-479/494-502 的编辑经 entitySlice.ts:104-121 只替换 store 内 entity/params，Scene3D 以 key={id} 复用组件不 remount，joint 不重建，滑杆只更新 helix 视觉。因此预设/导入的弹簧在 Rapier 中静默不存在（质量块自由落体），手动经 FixedJointDialog 创建的弹簧（两端 body 已注册、跨 commit）能创建一次但参数编辑永远无效。两处细节需修正但不改变结论：(a) 现有 useImpulseJointWhenReady 也依赖 render 期捕获的 ref，同批挂载时同样要等下一次 re-render 才生效，并非完全免疫竞态；(b) "可视化退回假位置"只持续到下一次 Scene3D re-render（如按播放），之后视觉会连上实际坠落的 body，但物理 joint 仍缺失。严重度维持 critical：8 个预设中 2 个核心物理演示静默失效、所有弹簧/绳长参数编辑无效且无任何报错，属于主功能完全不可用而非边缘缺陷。
>

</details>

### C2. [HIGH] 选中描边 Outlines 挂在 RigidBody 下而非 mesh 上，全部形状的选中高亮从未渲染

- **类别**: selection-ux
- **工作量**: S
- **状态**: CONFIRMED
- **涉及文件**: `frontend/src/components/EntityRenderer.tsx`、`frontend/src/components/Scene3D.test.tsx`、`frontend/src/__tests__/runtime-prop-sync.test.tsx`

**证据**

```text
EntityRenderer.tsx:362-370 把 <Outlines> 放在 <RigidBody>（:286）内部，与视觉 <mesh>（:335-349）平级；doubleArc 分支（:312-333）也放在 group 之外。drei 10.7.7 的 Outlines 只在父节点带 geometry 时创建描边网格：const parent = group.parent; if (parent && parent.geometry)（node_modules/@react-three/drei/core/Outlines.js:90-91）；@react-three/rapier 的 RigidBody 实际渲染 <object3D>，没有 geometry，分支永不进入。opacity={pulseOpacity} 未配 transparent，OutlinesMaterial 默认 opaque，alpha 也被忽略。Scene3D.test.tsx:34 把 Outlines mock 成 <div data-testid='outlines'>，runtime-prop-sync.test.tsx:57-59 mock 为 null，CI 无法发现。
```

**影响**

D-07 选中描边对 sphere/cuboid/cylinder/convexProfile/arc/doubleArc 全部失效；唯一反馈是 emissiveIntensity 0.35→0.8 的亮度变化，属于仅靠颜色传达状态，在 0.25 环境光的深色场景里很难辨认。

**修复方案**

将 Outlines 移入每个持有 geometry 的 mesh：普通/arc/convexProfile 放进 EntityRenderer.tsx:335-349 的 <mesh> 内；doubleArc 放进两个 band mesh（:315-323、:324-332），不要放 :314 的 group 或 RigidBody 下（两者的 Object3D/Group 均无 geometry）。若保留 opacity=0.8，需同时传 transparent={pulseOpacity < 1}（或把 opacity 设为 1 保持实心），否则 alpha 不生效。angle 建议保持默认 Math.PI（toCreasedNormals 在 π 时平滑法线、轮廓连续；改成 π/4 易在硬边处法线分裂产生描边缺口，除非目视验证确有需要），screenspace/thickness 可作目视微调项。测试侧：现有 Scene3D.test.tsx 已把 Outlines mock 成 div，可加 DOM 结构断言——outlines 元素的父节点应为 mesh 自定义元素而非 rigid-body 容器；更严格可用 @react-three/test-renderer 或 Playwright WebGL e2e 断言选中时描边 mesh 的 parent.geometry 非空。Spring/FixedJoint/Splice 当前同样仅靠颜色区分选中（SpringRenderer.tsx:167、SpliceRenderer.tsx:96、FixedJointRenderer.tsx:92-95），可作为后续统一的非颜色选中线索改进，不是本修复的前置条件。

<details><summary>验证记录（点击展开）</summary>

> 逐行核实，证据全部准确。1) d:/cty/my_code/physics4/frontend/src/components/EntityRenderer.tsx 中 <Outlines>（362-370）确实是 <RigidBody>（286）的直接子节点，与视觉 <mesh>（335-349）平级；doubleArc 分支（312-333）的 Outlines 同样在 :314 的 <group> 之外。2) @react-three/rapier 2.2.0 的 RigidBody 渲染 <RigidBodyContext.Provider><object3D>{children}</object3D></Provider>（node_modules/@react-three/rapier/dist/react-three-rapier.esm.js:1581-1592）；@react-three/fiber 通过 extend(THREE) 把 object3D 映射为 THREE.Object3D（react-three-fiber.esm.js:40，实测 Object3D 无 geometry）。3) @react-three/drei 10.7.7 的 Outlines 在 useLayoutEffect 取 group.parent，仅当 parent && parent.geometry 才创建描边 mesh（node_modules/@react-three/drei/core/Outlines.js:87-122），父节点为 Object3D 时静默不创建，故 sphere/cuboid/cylinder/convexProfile/arc/doubleArc 的 D-07 描边全部不渲染。4) 次要证据也成立：Outlines 默认 transparent=false（Outlines.js:60-73、130-146），EntityRenderer 只传 opacity=0.8 不传 transparent，材质混合关闭导致 alpha 被忽略（修复后需一并处理）。5) 测试遮蔽属实：frontend/src/components/Scene3D.test.tsx:34 把 Outlines mock 成 <div data-testid='outlines'>，但全文件无任何 getByTestId('outlines')/结构断言；frontend/src/__tests__/runtime-prop-sync.test.tsx:57-59 mock 为 null，CI 无法发现。6) 3D 视口内唯一选中线索确为 emissiveIntensity 0.35→0.8（EntityRenderer.tsx:321/330/347），配合 Scene3D.tsx:393 的 ambientLight 0.25，属于仅靠颜色/亮度传达状态；DOM 侧实体列表/属性面板不属于 3D 渲染反馈。修复主结构正确：Outlines 必须移入持有 geometry 的 mesh（普通形状 335-349 的 mesh；doubleArc 分别放进 315-323 与 324-332 两个 band mesh），放 group 或 RigidBody 下均无效。唯一可商榷的是 angle=Math.PI/4 的建议（可能使硬边法线分裂、描边出现缺口），不构成对发现本身的否定。
>

</details>

### C3. [HIGH] SpringRenderer 每帧 dispose 并重建整条 TubeGeometry，暂停/静止时仍全速分配且初始几何泄漏

- **类别**: render-performance
- **工作量**: M
- **状态**: CONFIRMED
- **涉及文件**: `frontend/src/components/SpringRenderer.tsx`、`frontend/src/components/Scene3D.tsx`

**证据**

```text
SpringRenderer.tsx:115-150 的 useFrame 没有 isRunning 或脏检查：每帧先 new Vector3 ×2（118-119），generateHelixPoints 生成 coils*16+1 个 Vector3（29、41-55、136），new CatmullRomCurve3（137），然后 geometryRef.current.dispose() 后 new TubeGeometry(curve, helixPoints.length*2, 0.03, 8, false)（146-147）。默认 8 圈时 points=129、tubularSegments=258，顶点约 (258+1)*(8+1)=2331，position/normal/uv/index 合计约 90-100KB，每帧重建并 dispose 一次，60fps 约 5-6MB/s；coils 由实时距离计算（134），拓扑随帧变化。Canvas 未设 frameloop（Scene3D.tsx:230-248），Physics 的 paused={!isRunning}（262）只停物理步进，暂停/静止时仍逐帧重建。另 SpringRenderer.tsx:164 在 JSX 中 geometry={new THREE.TubeGeometry(initialCurve, 64, 0.03, 8, false)}，每次 render 新建且从不 dispose，组件卸载也没有清理。
```

**影响**

单个弹簧在 60fps 下每秒产生约 5-6MB 临时 Buffer 并触发同量级 GPU buffer 重建/上传；多个弹簧线性放大，是约束数量增加后的首要性能瓶颈，低端设备掉帧；暂停编辑和静止场景也在空转。

**修复方案**

1) 删除 JSX 中的 geometry={new THREE.TubeGeometry(initialCurve, 64, 0.03, 8, false)}。R3F 不会自动释放 prop 传入的几何；改为 useMemo 创建一次初始几何（若走单位几何方案）或交给首帧创建，并在 useEffect cleanup 中 dispose geometryRef.current / 初始几何。2) 不要用 !isRunning 做早退：Physics paused 只停物理步进，PropertyPanel 修改 position 会通过 @react-three/rapier 的 useUpdateRigidBodyOptions→rigidBody.setTranslation 在暂停时移动刚体（EntityRenderer 的 position 属性），且弹簧常在暂停态创建/编辑；早退会让弹簧停在占位几何。改为按端点做脏检查：用复用的 Vector3 读 translation()，缓存上一帧 posA/posB（逐分量差 <1e-4 或距离平方 <1e-6 即 return）；body refs 刚就绪时置脏即可，无需 isRunning。3) 推荐彻底方案：预生成单位长度螺旋 TubeGeometry（沿 +Y，固定 coils，螺旋半径 0.06、管半径 0.03），每帧只设置 mesh.position=posA、quaternion=setFromUnitVectors(UP, dir)、scale.y=dist（与 FixedJointRenderer.tsx:62-100 的 LinkLine 同思路），用模块级临时 Vector3，零几何重建、零逐帧分配；代价是丢失现有'压缩时增加圈数'的动态视觉。若必须保留动态圈数，按 coils=3..16 预生成并在模块级缓存 14 个几何，只在圈数桶变化时切换 mesh.geometry，帧内仍只做单位变换。4) '固定线圈数 + 每帧改写 position/normal BufferAttribute' 对 TubeGeometry 不能直接成立：tube 的顶点排列、索引与 Frenet 框架依赖曲线，法线需整体重算；若坚持动态重建，按 (coils 桶, restLength, 端点位置) 只在跨阈值时重建一次，并考虑降低 radialSegments（8→6）。

<details><summary>验证记录（点击展开）</summary>

> 逐行核对，evidence 引用准确、问题真实存在。SpringRenderer.tsx:115-150 的 useFrame 无任何脏检查或暂停判断：118-119 每帧 new Vector3 ×2；generateHelixPoints（29/41-55/136）每帧新建 coils*16+1 个 Vector3；137 新建 CatmullRomCurve3；140-149 首次创建后每帧先 dispose 再 new TubeGeometry（146-147）。默认 coils=8 → 129 点、tubularSegments=258 → 顶点 (258+1)×(8+1)=2331；position/normal/uv/index = 27,972+27,972+18,648+24,768 ≈ 97KB/帧，60fps≈5.8MB/s，与 evidence 数字吻合（实际 TubeGeometry 内部还会额外产生数百 KB/帧 的 JS 临时数组与 Frenet 框架，CPU/GC 压力比 finding 所述更大）。Scene3D.tsx:230-248 Canvas 未设 frameloop；已在 @react-three/fiber@9.6.1 源码确认默认 'always'，useFrame 每帧执行。Physics paused={!isRunning}（262）在 @react-three/rapier@2.2.0 源码中仅跳过 world.step/插值，不停止 R3F 循环；而 store 默认 isRunning=false（D-04 初始暂停），因此暂停/静止时确实仍逐帧全量重建。初始几何泄漏也成立：164 行每次 React render new TubeGeometry(initialCurve,64,0.03,8,false)；R3F 9.6.1 的 applyProps 对 geometry 仅做 root[key]=value（BufferGeometry 无 set()，不会走 copy 分支），removeChild 的 disposeOnIdle 只对自身有 dispose() 的对象调用，而 THREE.Mesh 没有 dispose()，且 prop 传入的 geometry 不是 reconciler 子实例，因此替换与卸载都不会释放；组件也无 useEffect 清理，每次 render 泄漏约 585 顶点（≈25KB）的 GPU buffer。仅有两处细节不精确，不影响结论：'拓扑随帧变化'实际只在 round(coils) 跨桶时发生（静止时拓扑不变但仍每帧无条件重建）；'首要性能瓶颈/低端掉帧'未经 profiler 量化（presets 中 spring-oscillator 有 1 个、double-spring 有 4 个弹簧，成本随数量线性放大）。修复方向可行但含一个回归点：!isRunning 早退不安全——暂停时 PropertyPanel 修改 position 会经 @react-three/rapier 的 useUpdateRigidBodyOptions→rigidBody.setTranslation 移动刚体，且弹簧常在暂停态创建，早退会使弹簧停在初始占位几何；另外 TubeGeometry 无法简单'每帧只改写 position/normal attribute'。应在静态证据基础上按修正版修复。
>

</details>

### C4. [HIGH] 力矢量箭头按数组下标复用、逐箭头新建几何/材质/标签纹理，读数错误且 draw call 线性膨胀

- **类别**: rendering-correctness
- **工作量**: M
- **状态**: CONFIRMED
- **涉及文件**: `frontend/src/components/VectorRenderer.tsx`、`frontend/src/store/visualizationStore.ts`

**证据**

```text
箭头组只在首次有数据时创建（VectorRenderer.tsx:427-447，按当时的 forces 逐项建组并用 COLORS[force.type] 固化颜色/半径），之后仅按下标复用（469-494），既不按 force.type 匹配，也不把多余 group 设为 visible=false；力的顺序固定为 gravity→drag→spring→contact→field→net（270-348）。典型失败：静止/飞行物体首帧建组为 [gravity, net]，开始运动后 drag 插入下标 1，复用的槽位仍保留白色 net 材质与 0.07 头半径，真正的 net 箭头消失；contact/field 因 groupIdx >= groups.length 永远不渲染；力消失时 group 保留最后一帧变换形成冻结箭头。updateArrowGroup 的 _shaftRadius/_headRadius 参数未使用（101-108）。createArrowGroup（85-99）每次调用都新建 CylinderGeometry、ConeGeometry 和两份 MeshBasicMaterial，按“实体 × 每种力”逐个调用；每个标签还惰性创建独立 256×64 canvas、CanvasTexture、SpriteMaterial（43-51、136-142）。默认 showForceVectors=true（visualizationStore.ts:28）时每个动态刚体至少 gravity+net 两个箭头 = 4 mesh + 2 sprite = 6 draw call、4 套 geometry/material、2 张纹理；20 个实体即 120+ draw call。force 重算阈值 lastForceCalcRef.current >= 0.005（179-181）在 60Hz（16.7ms）和 120Hz（8.3ms）下都恒真，等于每帧全量重算，且每帧新建 Map/Set/数组/Vector3/Quaternion（176-198、370、117-119、406-425）；标签值逐帧变化时每帧 clearRect+fillText 并上传整张 256×64 RGBA 纹理（53-65、145-148、452/461/472/488）。
```

**影响**

力矢量是核心物理读数：常见运动场景下接触力/场力箭头永远不出现，合力箭头被阻力箭头顶替且颜色/粗细错误，消失的力留下冻结的“幽灵箭头”。同时 draw call、显存、每帧 GC 和纹理上传随实体数线性增长，几十个箭头即可造成帧时间抖动。

**修复方案**

1) 按实体维护 Map&lt;ForceType, Group[]&gt;（或 type+同类型序号 的池），每帧按当前 forces 增删/显隐：存在的组更新位置/方向/长度/颜色/可见性，不存在的组 visible=false 留在池中，彻底移除按下标对齐；必须支持同一实体多个 spring（不能只用 Map&lt;ForceType, Group&gt; 单值键）。2) 颜色与半径：普通箭头(0.015/0.045)与 net(0.025/0.07)各建模块级共享 shaft/head 几何，按 COLORS 缓存 MeshBasicMaterial；实体清理只回收池内自有资源，避免沿用 497-513 对共享 geometry/material 的 dispose；或改为两个 InstancedMesh(shaft/head)+instanceColor，用零缩放隐藏。3) 将重力/弹簧/场/接触/合力集中到一次可节流计算（15-30Hz 或 useBeforePhysicsStep；后者在 @react-three/rapier 2.2 可用且项目已有先例，但 120Hz 物理步进不等于省 CPU，需配合 scratch 复用），且 net 必须在合并最新 contact 后重算——当前 406-425 的 per-frame contact 会改变 forces 列表却不重算 net。4) useFrame 开头按 isRunning 或开关早退时，必须在暂停/新增实体/开关变化时做一次更新，并在 showForceVectors/showVelocityVectors 关闭时显式隐藏或回收已建组；复用模块级 scratch Vector3/Quaternion，避免 117-119 每箭头每帧分配。5) 标签不要逐箭头建 canvas 纹理：改用 drei Html/CSS2D 或 SDF 文本/共享 atlas；若保留 canvas，节流到 5-10Hz、量化数值并降低分辨率，仍只在字符串变化时重绘与 needsUpdate。6) updateArrowGroup 的 _shaftRadius/_headRadius 要么删除，要么真正用于匹配共享几何或 mesh.scale，避免创建时固化。

<details><summary>验证记录（点击展开）</summary>

> 逐行核对证据基本准确，问题真实存在。1) 组创建只在首次有数据时发生（VectorRenderer.tsx:427-447），按当时的 forces 逐项 createArrowGroup(COLORS[force.type], 半径)，颜色与半径被固化进几何/材质；之后复用路径（469-494）仅按下标取组，完全不比较 force.type，也不把多余组置 visible=false。updateArrowGroup 内 length<0.001 的隐藏分支实际不可达（scaleForceToLength 最小 0.3，arrowScale 最小 0.2），因此没有任何隐藏机制。2) 默认环境 gravity=-9.81、drag=0.1（simulationSlice.ts:20-26），showForceVectors 默认 true（visualizationStore.ts:28），实体默认 showForces=true（Entity.ts:37），且应用初始 paused（isRunning=false），Scene3D.tsx:323 无条件挂载 VectorRenderer，所以箭头组通常在暂停阶段按 [gravity, net] 建立；开播后速度>0.01 时 drag 被插入下标 1，复用原本白色 net 材质与 0.07 头半径的组，真正的 net 落到下标 2 而 groups.length=2，不渲染——与"典型失败"描述一致。3) 后出现的 contact/field 一旦超出已建组数就永不渲染；细节上若恰好能塞进已有槽位（如无 drag 的静止接触复用 net 槽）它会渲染，只是颜色/半径错误，所以"永远不渲染"略绝对，但 impact 限定"常见运动场景"时成立。4) 多余组不隐藏会产生冻结箭头：如 velocity 箭头开启时关闭 showForceVectors，force 组不再被更新也不回收，保留最后变换可见；速度/力开关切换同样造成下标错位。5) 资源/性能证据准确：85-99 每次调用新建 Cylinder/Cone 几何与两份 MeshBasicMaterial，43-51、136-142 每个箭头独立创建 256×64 canvas、CanvasTexture、SpriteMaterial；默认每动态刚体 gravity+net = 4 mesh + 2 sprite = 6 draw call（20 实体 120+，Bloom 还会放大开销）。6) 181-183 的 0.005s 阈值在 60/120Hz 恒真，等于每帧全量重算；187-197、218、333、370、406-425 每帧新建 Map/Set/数组，117-119 每个箭头每帧 new Vector3/Quaternion；53-65、145-148 在标签字符串变化时每帧 clearRect/fillText 并把整张 RGBA 纹理 needsUpdate（lastLabel 比较已存在，但运动中的数值频繁变化）。R3F 生命周期未规避：全部为单一 root group 的 imperative 更新，force 变化不会触发重挂载。修复方向成立，但原 fix 有回归点：Map<ForceType, Group> 单值键无法容纳同一刚体的多个 spring（springForceMap 可 push 多条）；useFrame 按 isRunning/开关提前 return 会跳过关闭开关后的隐藏与回收；useBeforePhysicsStep 是 120Hz 步进并非降频，且节流后 net 必须用最新 contact 重算；497-513 的逐组 dispose 与共享资源冲突，需改为池化回收。
>

</details>

### C5. [HIGH] 车削（revolve）以凸包渲染与碰撞：离轴空心轮廓的中心孔被填实，空心管变实心

- **类别**: correctness
- **工作量**: L
- **状态**: CONFIRMED
- **涉及文件**: `frontend/src/ecs/profileGeometry.ts`、`frontend/src/ecs/faceGeometry.ts`、`frontend/src/components/EntityRenderer.tsx`、`frontend/src/components/SketchBoard.tsx`、`frontend/src/components/objectFactory.ts`

**证据**

```text
EntityRenderer.tsx:213-222 用 computeHullPoints('convexProfile', params) 的采样点构造 ConvexGeometry；profileGeometry.ts:91-105 的 revolveProfile 只生成回转表面上的 n×24 个采样点（REVOLVE_SEGMENTS=24，:83），ConvexGeometry/ConvexHull 对这些点取凸包。用安装版 three 0.174.0 验证：轮廓 [(2,0),(3,0),(3,2),(2,2)] 回转 24 段后 ConvexHull.containsPoint(new Vector3(0,1,0)) 返回 true，半径 2 的中心孔被填满。碰撞也使用同一凸包：faceGeometry.ts:123-129 在 mode==='revolve' 时返回单个 convexHull。合法性只要求 x≥0 且凸（profileGeometry.ts:110-113），SketchBoard.tsx:18 只把顶点钳制到 x≥0，离轴圆环轮廓可正常提交；profile [[0,1],[2,0],[2,2]] 只在一点触轴也会被填实腰部。
```

**影响**

内半径 >0 的车削轮廓（环、套筒、花瓶）会被渲染并碰撞成实心圆盘/圆柱，用户画出的中心通道在视觉与物理中同时消失；孔洞、体积、质量与转动惯量全部错误，Preview 也显示实心体，用户很难意识到语义被改写。

**修复方案**

根治（保留空心车削语义）：1) 视觉：为 revolve 单独生成真正的回转面网格——用轮廓闭环（显式补 last→first 边；先按 shoelace 符号统一为 CCW 以获得外向法线）绕 Y 轴按 24 段生成四边形条带；x=0 的极点环合并为单点并跳过零面积三角形。EntityRenderer.renderGeometry（d:/cty/my_code/physics4/frontend/src/components/EntityRenderer.tsx）、ObjectBuilder.BuilderPreviewMesh、PlacementGhost 的 customGeometry 复用同一生成函数（ProfilePreview.tsx 未被引用，可删除或同步）；extrude 路径保持现有凸包（凸轮廓挤出的凸包是精确的）。几何随 params 重建并 dispose 旧 geometry。2) 碰撞：按 24 个角度扇区做体积分解——每个扇区取轮廓在 θ_i 与 θ_{i+1} 的两份拷贝（2n 个点）构造一个 ConvexHullCollider（faceId 仍为 'surface'，现有多 collider 摩擦映射不变）；不要把相邻轮廓顶点旋转小角度做成零厚度薄片。视觉与碰撞用同一组角度采样，内/外表面弦化一致；若担心 collider 数可把碰撞扇区降到 12 段。注意无 faces 的旧场景会走 EntityRenderer 的单 collider 回退路径，需要迁移挂 faces 或让回退路径也走扇区分解。3) 若短期不根治：把 isValidRevolveProfile 改为要求 x=0 与轮廓的交段覆盖整个 [y_min,y_max]（等价于存在沿 x=0 的边/共线链连接 y 的两个极值；用多边形与 x=0 求交实现），不要用『y 最小/最大两个顶点 x≈0』的顶点启发式——顶点并列/顺序会误杀合法轮廓（例如 [[1,0],[0,0],[0,2]] 的轴边端点并非唯一的 y 极值顶点）。ObjectBuilder/SketchBoard 明确提示『车削轮廓必须贴住中心轴，空心回转暂不支持』；同步更新 CONTEXT.md 的 Revolve 定义，补充离轴/单点触轴用例测试，并给已保存的 off-axis 场景加载提示。两种方案都不影响 placementCalc 用 revolveProfile 做半径包络与 pickFace 的 'surface' 面语义。

<details><summary>验证记录（点击展开）</summary>

> 逐行核实后证据基本完全属实。EntityRenderer.tsx 的 convexProfile 视觉分支（约 213-222 行）用 computeHullPoints 的同一份点集构造 ConvexGeometry；faceGeometry.ts:123-129 在 mode==='revolve' 时只返回一个 convexHull（无 faces 的旧路径 EntityRenderer.tsx:177-181 也走 ConvexHullCollider + 同一份点）；revolveProfile（profileGeometry.ts:91-105）只输出 n×24 个回转表面采样点（REVOLVE_SEGMENTS=24，:83），没有任何面/环向网格；isValidRevolveProfile（:110-113）只校验 x≥-EPS 与凸性；SketchBoard 仅在加点/拖点时钳制 x≥0（实际代码在 :36-38，finding 引用的 :18 是描述该行为的注释）；ObjectBuilder.tsx:330 的按钮即『车削（回转体）』，提交只经过上述校验，因此离轴凸轮廓可正常提交。用项目安装的 three 0.174.0 实测复现了 finding 的断言：轮廓 [(2,0),(3,0),(3,2),(2,2)] 回转 24 段后 ConvexHull.containsPoint(new Vector3(0,1,0)) = true，半径 2 的中心孔被填实；[[0,1],[2,0],[2,2]] 单点触轴时 (0.5,0.5,0) 也在凸包内（腰部被填实）。R3F/React 生命周期不会规避该问题：几何随 params useMemo 重建，没有 lathe/环向网格分支。ObjectBuilder.BuilderPreviewMesh 与 PlacementGhost 同样用 ConvexGeometry，所以视觉、碰撞、预览三者一致地错。需要修正的细节：(a) CONTEXT.md:39-40 目前把『旋转点集的凸包』写成 Revolve 的 canonical 定义，这只能说明实现按该（有缺陷的）规格做的，并不改变『车削（回转体）』对离轴空心轮廓语义被改写的事实；修复时需同步更新领域文档与已存场景兼容策略。(b) impact 中『质量与转动惯量全部错误』过重：质量是用户手填并经 RigidBody.setAdditionalMass 设定，与体积无关；转动惯量在 density:0 面 collider + setAdditionalMass 链路下另有既有问题，不应归因于孔洞填充。(c) 修复方案方向正确但技术细节需修正（见 correctedFix）：LatheGeometry 不能直接套用（其文档要求 x>0、按开放折线处理、不自动闭合 last→first），字面按『相邻两轮廓顶点绕 Y 轴小角度旋转构成楔块』会得到零厚度共面点集，Rapier convexHull 会退化。未发现引用不实或问题不存在的证据，故判 CONFIRMED；若团队正式把凸包定义为唯一语义，可降为 medium，但当前校验与 UI 并未表达该限制。
>

</details>

### C6. [HIGH] 3D 指针交互链缺陷：放置 ghost 全场景 raycast、pointerdown 用旧命中点、空白点击被隐形平面吞掉、实体上限静默失败

- **类别**: correctness
- **工作量**: M
- **状态**: CONFIRMED
- **涉及文件**: `frontend/src/components/PlacementGhost.tsx`、`frontend/src/components/Scene3D.tsx`、`frontend/src/store/entitySlice.ts`、`frontend/src/components/App.tsx`、`frontend/src/components/ObjectBuilder.tsx`

**证据**

```text
（合并：PlacementGhost raycast/旧命中、隐形平面空白点击、实体上限静默三条）PlacementGhost.tsx:137 的 pointermove 监听未做 rAF 合并或节流；:90-107 每次事件都 raycaster.setFromCamera 后执行 raycaster.intersectObjects(scene.children, true)，递归求交整棵场景树并排序全部命中（Stars 3000、力场 InstancedMesh、Grid、虚影自身），hasEntityAncestor 只能在求交完成后过滤。:46 的 hitRef 初值为 {point:[0,0,0],normal:[0,1,0]}，只在 onPointerMove/onWheel 更新；onPointerDown（:119-128）立即读 hitRef 落位，没有按事件坐标重新 raycast；Playwright 实测进入放置后不移动指针，ghost 世界坐标为 [0,0,0]，用 CDP 发 touchStart/touchEnd（无 touchMove）到画布 80%/30% 时实体 transform.position=[0,1,0]，先 mouse move 再落位才是 [-9.14,1,-16.73]。:125 的 addEntity 返回 false（entitySlice.ts:23/58-68 达到 MAX_ENTITIES=50）时静默保留 placement，ghost 始终青色，App.tsx:271-290 无提示；对比 ObjectBuilder.tsx:207-211 的普通添加路径会显示“场景已达到最大实体数量 (50 个)”。另 Scene3D.tsx:335-341 用一个 visible={false} 的 2000×2000 plane（position=[0,0,-500]）承接 onPointerMissed；three 0.174 的 Raycaster.intersect 只检查 layers，不检查 object.visible（node_modules/three/src/core/Raycaster.js:102-112），R3F 会把该 mesh 放进 interaction，pointerMissed 仅在 isClickEvent && !hits.length 时触发，默认视角约 70%（16:9）/97%（竖屏）的空白点击被该平面命中，选中无法取消；selectEntity(null) 也不修改 fixedJointStage，与 :334 注释不符。
```

**影响**

触摸轻点、以及任何 pointerdown 先于 pointermove 的序列，都会把物体放到世界原点或上一次悬停点，移动端虚影放置基本不可用；高回报率鼠标/触控板下每次 pointermove 全场景递归求交，放置模式明显卡顿；点击空白取消选中是 D-07 核心交互，现在大部分空白区域失效且随相机朝向变化；第 51 个物体点击无任何反馈。

**修复方案**

1) PlacementGhost 抽出 updateHitAt(clientX,clientY)：pointermove 与捕获阶段 pointerdown 都用事件坐标重算 hitRef 后再 ghostPosition/addEntity；进入 placement 时把 hitRef 置为无效态并隐藏 ghost，直到首次有效命中（避免原点落位与跨会话残影）。2) pointermove 只缓存 clientX/Y，用 rAF 合并（每帧最多一次）；raycast 改为对显式实体 mesh 目标列表（scene.traverse 收集含 userData.entityId 的 mesh，或 EntityRenderer 维护注册表）执行 intersectObjects(targets,false)，排除 ghost 自身；不要仅靠 layer 过滤——须给专用 raycaster 设置 layers 且实体仍保留 layer 0，否则会破坏 R3F 的选择拾取。3) 删除 Scene3D.tsx:335-341 的隐形 plane，改用 <Canvas onPointerMissed={() => { selectEntity(null); exitFixedJointMode(); }}>（无命中时 hits.length===0 才触发，正好实现空白取消选中并退出连接模式）；若保留该 mesh，至少加 raycast={() => null}，但依赖对象级 pointerMissed 的派发顺序较脆弱，不推荐。4) ObjectBuilder 的 handleStartPlacement 前检查 entities.size >= MAX_ENTITIES 并禁用/提示；PlacementGhost 中 addEntity 返回 false 时写 placementError 并由 PlacementHint/全局 banner 显示文案，无效态同时用图标/文字（不只靠颜色）表达。5) 修正 Scene3D.tsx:334 注释与实现不一致：要么在空白点击处理里调用 exitFixedJointMode，要么改注释。

<details><summary>验证记录（点击展开）</summary>

> 逐行核实后四条子问题均成立，引用行号与依赖源码版本准确。(1) PlacementGhost.tsx:90-107/137：pointermove 每次 setFromCamera 后对 scene.children 递归 intersectObjects(true)，无 rAF/节流；排序后 :98 才用 hasEntityAncestor 过滤，Stars(3000 Points)、Grid、ForceField 的 InstancedMesh/lineSegments 与 ghost 自身全部参与求交——性能设计缺陷确凿（卡顿幅度需 profiler）。(2) hitRef 初值 [0,0,0]/[0,1,0]（:46），仅 pointermove(:102)/wheel(:104) 更新；pointerdown(:119-128) 直接读取落位，不按事件坐标重算；进入 placement 只重置 wheelRef(:69-72)，hitRef 跨会话残留；首次 move 前 ghost group 停在 [0,0,0]，默认球 r=1 时落位为 ghostPosition([0,0,0],[0,1,0])=[0,1,0]，与 evidence 的 Playwright 数值吻合；触屏 tap 无 pointermove，必然落到原点/旧点，桌面因有 pointermove 大多正常。(3) entitySlice.ts:23/58-68 的 MAX_ENTITIES=50 与 addEntity 返回 false；PlacementGhost.tsx:125-127 失败时不退出放置且无提示，App.tsx:271-290 PlacementHint 无错误态，而 ObjectBuilder.tsx:207-211 普通路径有提示，不一致成立。(4) Scene3D.tsx:335-341 的 visible=false 2000×2000 plane：已核实 three 0.174 Raycaster.js:102-112 只检查 layers、不检查 visible，Mesh.raycast 亦不看 visible；R3F 9.6.1 的 EVENT_REGEX（events-*.esm.js:370）覆盖 onPointerMissed，applyProps(:384-386/458-466) 会把它加入 interaction，raycaster 为 new Raycaster() 默认 far=Infinity（Raycaster.js:9），故 camera far=200 挡不住 z=-500 的命中。对象级 pointerMissed 在无命中时对全部 interaction 派发（:869-873），点击命中该 plane 时它处于 initialHits 而被 :926/:933 过滤，因此大部分空白点击不清除选中。我用 three 复算默认相机 [12,10,12]/target[0,2,0]/fov45：该 plane 命中屏幕射线比例 69.8%（16:9）、95.7%（3:4）、99.2%（9:16），与证据的 ~70%/97% 吻合，随相机朝向变化的说法亦成立。唯一不精确处：\"pointerMissed 仅在 isClickEvent && !hits.length 时触发\" 只描述 Canvas 级路径，对象级还会在点击命中其他对象时对未命中对象派发（:926/:933），但对该 plane 的结论不变，不影响判定。另 selectEntity 只写 selectedEntityId（entitySlice.ts:102），确实不修改 fixedJointStage（uiSlice.ts:124-125 另有 exitFixedJointMode），与 Scene3D.tsx:334 注释不符。修复方向可行，细节需修正见 correctedFix。严重度维持 high：桌面/触屏放置与 D-07 空白取消选中均受实质影响，上限静默失败虽边缘但确实无反馈；性能幅度需运行期 profiler，但设计缺陷本身已由静态代码确证。
>

</details>

### PARTIAL（方向成立，细节/严重度/修复需修正）

### P1. [HIGH] 后处理配置失效且开销过高：ACES 被 EffectComposer 覆盖、Bloom 阈值 1 高于所有自发光亮度、默认 8x MSAA+HalfFloat 叠加 dpr≤2

- **类别**: post-processing
- **工作量**: M
- **状态**: PARTIAL（需运行时/profiler 复核）
- **涉及文件**: `frontend/src/components/Scene3D.tsx`、`frontend/src/components/EntityRenderer.tsx`、`frontend/src/components/ConveyorBeltVisual.tsx`、`frontend/src/components/FixedJointRenderer.tsx`、`frontend/src/components/ForceFieldLines.tsx`、`frontend/src/components/ObjectBuilder.tsx`、`frontend/src/components/TrackBuilder.tsx`、`frontend/src/components/ProfilePreview.tsx`

**证据**

```text
（合并：后处理 MSAA/分辨率开销与 ACES/Bloom 失效两条）Scene3D.tsx:238-242 在 Canvas gl 上设置 ACESFilmicToneMapping/exposure，但 :418-420 的 <EffectComposer> 只有 Bloom；@react-three/postprocessing 3.0.4 挂载时强制 renderer.toneMapping=NoToneMapping 且不会自动加 ToneMappingEffect，未渲染 <ToneMapping>，ACES 是死代码。Bloom luminanceThreshold=1，而实体 emissiveIntensity 最高 0.8（EntityRenderer.tsx:342-348），经 sRGB→线性后通道 ≤1；传送带 0.6（ConveyorBeltVisual.tsx:55-62）、关节 0.3（FixedJointRenderer.tsx:91-97）、力线 opacity 0.6 且 1px 线宽（ForceFieldLines.tsx:353-355），高通无输入。Canvas 未设 dpr（R3F 默认 [1,2]，node_modules/@react-three/fiber/dist/events-b389eeca.esm.js:15604）且 gl.antialias=true（Scene3D.tsx:239）；EffectComposer 默认 multisampling=8、frameBufferType=HalfFloatType（node_modules/@react-three/postprocessing/dist/index.js 默认参数 multisampling:_=8,frameBufferType:S=xe）。几何边缘 AA 实际由 composer 的 8x MSAA 承担，context 级 antialias 只作用于最后的全屏 quad，属于重复成本。
```

**影响**

Sci-fi Lab 的核心视觉承诺（发光/辉光、全息质感）没有实现；Bloom 的降采样/模糊/额外 render target 全部白付；2x DPR + 8x MSAA + RGBA16F 大尺寸 target 是主要填充率/带宽瓶颈，Bloom mipmapBlur 再叠加一层；ACES 缺失导致 >1 高光直接裁切，预览 Canvas（无 composer，走默认 ACES）与主场景亮度不一致。

**修复方案**

1) 在 EffectComposer 内 Bloom 之后添加 <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />（ToneMapping 从 @react-three/postprocessing、ToneMappingMode 从 postprocessing 导入；该版本 ToneMappingEffect 默认 mode=AGX，必须显式指定），并删除 Canvas gl 上的 toneMapping/toneMappingExposure。2) 发光元素改为 HDR：emissiveIntensity > 1（建议 1.5-3），Bloom luminanceThreshold 保持 0.9-1；若只降阈值，需约 0.3-0.5 才能覆盖默认实体色的亮度，0.6-0.8 基本无效。3) 抗锯齿：显式 gl={{ antialias: false }}（R3F 的 WebGLRenderer 默认 antialias:true，删属性关不掉）；EffectComposer 设 multisampling={0} + <SMAA/>（置于 ToneMapping 之后）或 multisampling={4}。4) Canvas 设 dpr={[1, 1.5]}，可配合 performance={{ min: 0.5 }} 自适应。5) 不要依赖 Bloom resolutionScale（mipmapBlur 下已废弃且不生效），要省 bloom 开销应调低 levels（默认 8）或 radius。6) 同步更新 Scene3D.test.tsx 的 postprocessing mock（补 ToneMapping）以保持测试通过。

<details><summary>验证记录（点击展开）</summary>

> 核心诊断成立，但修复细节有多处错误。逐项核实：(1) Scene3D.tsx:238-242 确在 Canvas gl 上设置 ACESFilmicToneMapping/toneMappingExposure，而 :418-420 的 EffectComposer 只有 Bloom；@react-three/postprocessing 3.0.4 安装包的 EffectComposer 在 useEffect 中把 renderer.toneMapping 强制为 NoToneMapping（依赖仅 [gl]），且不会自动加 ToneMappingEffect；three 0.174 渲染到 WebGLRenderTarget 时本身就不应用 renderer.toneMapping（three.module.js:6921-6926、16163-16169），postprocessing 的 EffectMaterial 为 toneMapped:false（build:14660）且 RenderPass 把场景渲染进 inputBuffer，因此主场景 ACES 确实完全不生效，"ACES 是死代码"成立（R3F 的 Canvas 每次重渲染会经 configure/applyProps 把 gl.toneMapping 写回 ACES——CanvasImpl 的 layout effect 无依赖数组，但离屏 pass 会被 three 忽略，不改变结论）。(2) Bloom luminanceThreshold=1，emissiveIntensity 最大 0.8（EntityRenderer.tsx:347；传送带 0.6、关节 0.3），默认实体色 #f4a261/#2a9d8f/#457b9d/#9b5de5 的线性亮度×0.8 仅约 0.14-0.37，当前灯光（0.8+0.2 平行光、0.25 环境）下白色漫反射也仅约 0.4，场景确实无 >1 输入，bloom 的 luminance + mipmap 8 级模糊每帧空转，成立。(3) @react-three/postprocessing 组件默认 multisampling=8、frameBufferType=HalfFloatType（dist 已核对），composer 的 input/output 双缓冲按 drawingBufferSize（CSS×pixelRatio）创建；Scene3D 未设 dpr（R3F 默认 [1,2]，fiber dist:15604），gl.antialias:true 的 context AA 只作用于最终全屏 quad，构成重复成本，成立。但 fix 有误：(a) 仅删除 antialias:true 不会关闭 AA——R3F 创建 WebGLRenderer 的 defaultProps 默认 antialias:true，必须显式 antialias:false；(b) Bloom 的 resolutionScale 在 mipmapBlur 下已废弃且实现上不生效（mipmapBlurPass.setSize 使用未缩放尺寸，resolution 只影响非 mipmap 的 renderTarget/blurPass），应改调低 levels/radius；(c) 阈值只降到 0.6-0.8 多半仍不发光（Bloom 用 Rec.709 亮度），稳妥做法是把发光元素 emissiveIntensity 提到 >1（HDR）并保持阈值 ~0.9-1，或把阈值降到 ~0.3-0.5；(d) 该版本 ToneMappingEffect 默认 mode=AGX，必须显式 ACES_FILMIC（fix 已写对）；(e) 删除 gl.toneMapping 属清理（离屏 pass 本就忽略 renderer.toneMapping，不会双重 tone mapping），不是修复必需。另 "主要填充率/带宽瓶颈" 与最终视觉效果仍需 profiler/实机确认。综合：问题真实、证据准确，但修复方案有误，判 PARTIAL。
>
> 核心证据逐行核实为真，但影响表述与修复方案有实质偏差。(1) ACES 失效成立：@react-three/postprocessing 3.0.4 的 EffectComposer 在 useEffect 中保存并把 renderer.toneMapping 置为 NoToneMapping（dist/index.js: const C=d.toneMapping; d.toneMapping=_e; 卸载时恢复），且只创建 RenderPass，不会自动加 ToneMappingEffect；Scene3D.tsx:418-420 确实只有 Bloom。并且 three r174 仅在 currentRenderTarget===null（直接渲染到屏幕）时应用 tone mapping，composer 把场景渲染进 RenderTarget，最终 EffectPass 的 shader 也不含 tonemapping_fragment，所以即便 R3F 因 inline gl 对象在 CanvasImpl 每次重渲染时重新 applyProps 把 ACES 写回 renderer，画面仍无 ACES。ObjectBuilder/TrackBuilder/ProfilePreview 的预览 Canvas 无 composer，R3F v9 默认 flat=false 时确实设 ACESFilmicToneMapping，主场景与预览不一致成立。(2) Bloom 阈值 1 高于现有 emissive 成立：EntityRenderer 选中 0.8/普通 0.35、ConveyorBeltVisual 0.6、FixedJointRenderer 0.3、ForceFieldLines opacity 0.6 均核实；sRGB→线性后这些材质亮度约 0.06–0.37，默认 roughness 0.6/metalness 0.1 下镜面高光也 <1，发光元素确实不触发 bloom。但“高通无输入/全部白付”太绝对：roughness/metalness 用户可调（导线预设 metalness 0.8/roughness 0.4），PBR 高光可局部 >1 给 bloom 输入；且 postprocessing 6.39.3 的 Bloom 默认阈值本来就是 1.0。(3) 性能证据成立：composer 默认 multisampling=8、HalfFloatType 已在 dist 核实；postprocessing 的 EffectComposer.setSize 读取 renderer.getDrawingBufferSize()，dpr≤2 确实放大 target；inputBuffer.clone() 复制 samples（three r174 RenderTarget.copy），两个 8x MSAA RGBA16F buffer 加全分辨率 Bloom luminance target，开销真实；R3F 默认 antialias:true，而 composer 最终只绘制全屏 quad，context MSAA 基本白付。但“主要填充率/带宽瓶颈”需 GPU profiler 证实。(4) 修复有误：@react-three/postprocessing 3.0.4 的 EffectComposer resolutionScale 只用于 enableNormalPass 的 normal pass（默认关闭即无效），Bloom 的 resolutionScale 在 mipmapBlur=true 时 deprecated 且被忽略，不能降低主渲染分辨率；仅“移除 antialias:true”不会关闭 AA（R3F 默认就是 antialias:true，必须显式 false，且 AA 只能在 WebGL context 创建时设定）；只把 Bloom 阈值降到 0.6–0.8 也仍高于当前 emissive 的实际亮度（约 0.06–0.37），需要 HDR emissive。加 ToneMapping 的方案可行，ToneMapping 与 ToneMappingMode.ACES_FILMIC 两个导出均存在。
>

</details>

### P2. [HIGH] 2048² 阴影每帧渲染但地面没有任何接收者，正交范围 ±30 也与 100×100 场景不匹配

- **类别**: shadows
- **工作量**: M
- **状态**: PARTIAL（需运行时/profiler 复核）
- **涉及文件**: `frontend/src/components/Scene3D.tsx`、`frontend/src/components/EntityRenderer.tsx`

**证据**

```text
Scene3D.tsx:27-33 的 Ground 只有 <RigidBody>+<CuboidCollider>，没有 mesh；全项目 receiveShadow 只出现在实体 mesh（EntityRenderer.tsx:315/324/336-337）。drei <Grid>（Scene3D.tsx:369-381）用自定义 GridMaterial，不能接收阴影。Grid/地面碰撞体为 100×100（:371、:30），但主平行光 shadow map 2048²（:400-401）、正交范围仅 ±30（:403-406），且只有 shadow-bias={-0.0005}（:407）没有 normalBias。
```

**影响**

每帧渲染 2048×2048 PCFSoft 阴影贴图，但地面永远不显示阴影，物体看起来悬浮在网格上；x/z 超过 ±30 的物体阴影直接缺失；球/圆柱等曲面缺少 normalBias 容易出现 shadow acne。阴影成本与视觉收益严重不匹配。

**修复方案**

1) 恢复「可见且受光」的地面，而不是纯 ShadowMaterial：在 Ground 的 RigidBody 内恢复 Phase 1 的 <mesh receiveShadow position={[0,-0.5,0]}><boxGeometry args={[100,1,100]}/><meshStandardMaterial color="#151520"~"#1a1a2a"（中等暗度、受光的深蓝灰，不能近黑，否则阴影仍不可见） roughness={0.9} metalness={0}/></mesh>（顶面 y=0，Grid 保持 y=0.01）；若要保留深空透视，用半透明受光 MeshStandardMaterial 地板。unlit 的 ShadowMaterial 在 #050511 背景上不可见，不建议单独使用。2) 覆盖范围按实际场景拟合：典型内容在 ±10~±30 内，保持当前 ±30 光空间即可；确需覆盖整个 100×100 地面时，把地面 AABB 投影到光空间计算 ortho 边界（约 |u|≤69.3、|v|≤56.2），必要时沿主光方向外移光源使整块地面位于 near/far 之间，修改后手动调用 light.shadow.camera.updateProjectionMatrix()。3) mapSize 保持 2048（仅当覆盖缩小后才建议 1024）；不要运行时改 mapSize（已分配的 shadow.map 不会重建）。4) 加 shadow-normalBias≈0.02，并在浏览器确认无 peter-panning 后再微调 shadow-bias。5) 暂停优化：paused 且无阴影相关变更时设 gl.shadowMap.autoUpdate=false，并在 entities 增删、transform 编辑（含暂停态 PropertyPanel 编辑）、放置、reset 时置 gl.shadowMap.needsUpdate=true；运行中保持 autoUpdate=true。6) 用 Playwright 截图 + Chrome profiler 验证接触阴影可见性、Grid 与阴影接收面的透明排序/z-fighting、acne/peter-panning 以及 2048 shadow pass 的 GPU 时间，再决定是否降 1024 或改用 ContactShadows。

<details><summary>验证记录（点击展开）</summary>

> 逐行核实，核心证据全部准确。1) Scene3D.tsx:27-33 的 Ground 确实只有 RigidBody+CuboidCollider，无 mesh；git 历史显示带 receiveShadow 的 100×1×100 地面盒自首个提交就存在，在 27f194f（Sci-fi Lab 重设计 WIP，同提交加入 Stars/Bloom/深空背景）中被删除且未补回任何接收面，属回归；Ticket 4 只要求「发光网格地面」，未声明放弃地面阴影。2) frontend/src 内 receiveShadow 仅 EntityRenderer.tsx:315/324/337；drei 10.7.7 的 Grid 源码（node_modules/@react-three/drei/core/Grid.js）是自定义 GridMaterial（ShaderMaterial，无 shadowmap chunk，也未传 receiveShadow），确实不能接收阴影。3) Grid args=[100,100]、CuboidCollider args=[50,0.5,50]（100×100）、平行光 mapSize 2048²、正交 ±30、仅 shadow-bias=-0.0005 无 normalBias，引用准确。4) R3F 9.6.1 布尔 shadows→PCFSoftShadowMap；three 0.174 WebGLShadowMap 默认 autoUpdate=true；src 无 frameloop/invalidate/shadowMap 覆盖，因此 2048² 阴影 pass 每帧执行，应用默认暂停（isRunning=false）时 R3F 仍按 always 连续渲染。两点细节需修正：a) ±30 是光空间正交范围，投到地面是约 60×74 的旋转平行四边形，并非世界 x/z ±30，「x/z 超过 ±30 的物体阴影直接缺失」不精确（如 (40,0,0) 仍在范围内，(30,0,30) 反而出界），但 ±30 视锥与 100×100 网格不匹配的结论成立；b) 「缺 normalBias 容易 acne」无法静态证实（现有 -0.0005 在 near 0.5/far 80 下已有一定深度偏移），需实机观察。另外实体 mesh 仍是接收者（实体间互相投影），所以并非整个 shadow pass 零收益，「成本与收益严重不匹配」略有夸大，但不影响问题成立。修复方向正确：ShadowMaterial 在 three r174 存在且只渲染阴影；不过原 fix 的 1024+±50 组合会把纹素密度从约 34/单位降到约 10/单位（约 3 倍劣化），且暂停关 autoUpdate 需处理暂停期实体增删/移动的 needsUpdate，否则阴影会陈旧。
>
> 静态证据逐条核实属实：d:/cty/my_code/physics4/frontend/src/components/Scene3D.tsx:27-33 的 Ground 只有 RigidBody+CuboidCollider、无 mesh；frontend/src 内 receiveShadow 仅出现在 EntityRenderer.tsx:315/324/336-337；drei Grid 用自定义 ShaderMaterial（node_modules/@react-three/drei/core/Grid.js 的 GridMaterial，transparent，不参与光照/阴影）；Grid 与地面碰撞体均为 100×100（Scene3D.tsx:369-381、:30）；主光 2048²、ortho ±30、仅 shadow-bias 无 normalBias（:396-408）。运行时语义也成立：Canvas 默认 frameloop='always'，R3F 布尔 shadows→PCFSoftShadowMap，three 的 WebGLShadowMap.autoUpdate 默认 true（three/src/renderers/webgl/WebGLShadowMap.js:66），castShadow 平行光每帧执行 shadow pass。git 27f194f 证明这是回归而非设计：该 WIP 删除 Ground 的 <mesh receiveShadow><boxGeometry 100×1×100>，注释却仍写「Phase 1 遗留—保持不变」，而 01-02-PLAN.md:892 的验收要求「物体有柔和阴影投射到地面」。因此「地面无接收者、阴影 pass 白跑、Grid 扩到 100 而 shadow 范围未跟随」这一核心问题真实存在。
> 
> 但影响与修复有实质错误，故不能判 CONFIRMED：
> 1) 「x/z 超过 ±30 的阴影直接缺失」不成立。±30 是光空间 ortho 界；倾斜主光（约 54°）投影到 y=0 的覆盖是旋转平行四边形，内切圆半径≈37，x 轴约 ±44.5、z 轴约 ±36、顶点约 ±47.6；只有网格外缘/角才缺阴影。且 (50,50) 一类点落在阴影相机近平面（光源 (15,25,10) 的深度=0 分界线）背后，单纯扩大 ortho 也覆盖不到，需把光源沿同方向外移。实际 preset 全在 ±4 内（frontend/src/presets），典型场景基本无感。
> 2) 「球/圆柱缺少 normalBias 容易出现 shadow acne」是推测：当前地面无 receiver，地面 acne 不可能发生；实体间 acne 需浏览器验证。
> 3) 「每帧 2048² 成本与视觉收益严重不匹配」未量化：实体 mesh 间仍在消费这张 shadow map（receiveShadow 存在），少量低模的 shadow pass 很可能远小于 1ms，需 profiler 才能定级。
> 4) 修复方案有坑：在 #050511 近黑背景上，把 unlit 的黑色 ShadowMaterial 放在 y=0.005、Grid（y=0.01）下方，只会把近黑背景再压暗约 30%，Grid 线绘制在其上不受影响，阴影几乎不可见，无法解决「悬浮感」；「shadow camera 覆盖 ±50」即使按光空间也不足以覆盖 100×100 地面（方形角点 |u|≈69.3、|v|≈56.2）；运行时改 shadow camera 需手动 updateProjectionMatrix（three 只在 shadow.map 首次分配时调用，WebGLShadowMap.js:153），mapSize 在分配后改不会重建 RT；1024 配合扩大覆盖会让 texel 从 ≈0.029 恶化到 0.1+；暂停冻结 autoUpdate 时 PropertyPanel 可在暂停态编辑 transform（PropertyPanel.tsx:294-331），无失效处理会留下过期阴影。
>

</details>

### P3. [HIGH] 轨迹渲染不响应暂停、暂停→恢复清空轨迹、实体开关不隐藏旧轨迹，且采样持续分配

- **类别**: correctness
- **工作量**: M
- **状态**: PARTIAL
- **涉及文件**: `frontend/src/components/TrajectoryRenderer.tsx`、`frontend/src/ecs/TrajectoryBuffer.ts`、`frontend/src/components/Scene3D.tsx`、`frontend/src/store/entitySlice.ts`

**证据**

```text
TrajectoryRenderer.tsx:28-42 的 useFrame 只判断 showTrails，从未读取 isRunning；物理暂停由 Scene3D.tsx:262 的 paused={!isRunning} 实现，暂停时 Rapier 保留最后 linvel，仍以 30Hz 将同一位置写入缓冲（53-60）；TrajectoryBuffer.ts:31-43 用持续前进的 performance.now() 裁掉 10s 前的点，长暂停中速度 ≥0.01 的物体轨迹会坍缩成一个点。恢复逻辑 TrajectoryRenderer.tsx:147-155 把“暂停→运行”当作重置执行 entry.buffer.clear()，每次普通恢复都清空全部轨迹；且清空只作用于 buffer，geo.setDrawRange(0, count)（129）只在采样时更新，物体静止时旧轨迹仍留在几何体中。实体级开关：PropertyPanel.tsx:896-897 → toggleTrailVisibility 只改 trail.visible（entitySlice.ts:138-150），TrajectoryRenderer.tsx:44-48 遇到 visible===false 仅 continue，从未设置 entry.line.visible=false，旧轨迹冻结可见；VectorRenderer.tsx:408/437/456/477 对 showForces/showVelocity=false 也只是跳过更新，已存在的箭头停最后位置。采样分配：TrajectoryBuffer.ts:29-47 的 getPoints 每次分配 Vector3[] 并为每个点 new Vector3（最多 300），30Hz 每移动实体约 9000 个 Vector3/s；几何容量硬编码 300（TrajectoryRenderer.tsx:66-67），而 TrajectoryBuffer.ts:3 的 MAX_POINTS=600、MAX_AGE_SECONDS=10（注释仍写 5 秒），setXYZ 未 clamp，setDrawRange 可能包含旧顶点导致轨迹连向 (0,0,0)。
```

**影响**

用户暂停观察时轨迹仍在变化甚至消失；任何一次暂停/恢复都会丢失整段轨迹（或留下旧轨迹），轨迹功能最核心的“暂停查看”用途被破坏；实体开关表现为失效；持续 GC 抖动与轨迹损坏风险。

**修复方案**

1) 采样门控：TrajectoryRenderer 订阅 isRunning（已订阅），useFrame 中暂停时跳过采样；但把“已删除实体清理”放在暂停判断之前（或移入 entities 变化的 effect），避免暂停时删除/重置/加载场景残留轨迹线。2) 重置清空：删除 145-155 的 pause→run 启发式，改为订阅 resetCounter（对齐 ChartSampler.ts:41-50 的既有模式）；变化时对每个 entry 执行 buffer.clear()、lastSampleTime 清理、posAttr.needsUpdate=true、geo.setDrawRange(0,0)，必要时 line.visible=false。3) 实体可见性：每帧/组件更新时执行 entry.line.visible = trailComp?.visible !== false；隐藏时同时 buffer.clear() + setDrawRange(0,0) 并跳过采样；全局 showTrails 的 group.visible 逻辑保留。4) VectorRenderer：按当前 velocity/forces 实际数量把多余 group 置 visible=false，实体/全局开关关闭时对对应组置 visible=false，data 不存在的实体走现有 dispose 清理（注意 label sprite 释放），并修正 groups 索引与力类型集合变化时的复用错位。5) 零分配：TrajectoryBuffer 增加 copyInto(dst: Float32Array, now: number): number，采样时复用 scratch Vector3 与单一 THREE.Color；容量由共享常量 Math.ceil(MAX_AGE_SECONDS / SAMPLE_INTERVAL) + 1 单点导出并 clamp（10s/30Hz 应为 301），同时修正“5 秒”过时注释。6) 合并 LineSegments 作为独立性能项评估（顶点数翻倍，非必需），优先完成 1-5。

<details><summary>验证记录（点击展开）</summary>

> 核心问题成立，但有一处证据失实、修复方案存在回归风险，故判 PARTIAL。
> 
> 已逐行核实的真实问题：
> 1) 暂停不冻结采样：属实。d:/cty/my_code/physics4/frontend/src/components/TrajectoryRenderer.tsx:28-29 的 useFrame 只判断 showTrails，未读 isRunning。@react-three/rapier 的 paused 仅跳过 world.step（node_modules/@react-three/rapier/dist/react-three-rapier.esm.js:1086-1090），不冻结刚体速度；Canvas 未设 frameloop（默认 always），故暂停时 linvel 保留、30Hz 继续把同一 translation 写入缓冲。TrajectoryBuffer.ts:31-37 用持续前进的 performance.now()/1000 做 10s 截止，暂停超过 10s 后旧点全被裁掉，运动中暂停的物体会把轨迹坍缩成重复点（速度<0.01 时采样被跳过、几何不更新，旧轨迹反而冻结保留）。
> 2) 暂停→恢复清空轨迹：属实。TrajectoryRenderer.tsx:145-155 的无依赖 effect 在每次渲染后比较 prevRunning，false→true 即对全部 entry.buffer.clear()；Toolbar.tsx:74 的播放/暂停按钮直接调用 toggle()（App.tsx:99 Space 亦然），所以任何普通恢复都会清空整段轨迹。且 clear() 只清 buffer，geometry 与 drawRange 只在采样时更新（129 行），物体静止时旧轨迹会继续留在几何体中。
> 3) 实体开关不隐藏旧轨迹：属实。PropertyPanel.tsx:896-897 → entitySlice.ts:138-151 只替换 trail.visible；TrajectoryRenderer.tsx:44-48 遇到 visible===false 仅 continue，从不设置 entry.line.visible=false。
> 4) VectorRenderer 方向正确但表述偏粗：实体级 showVelocity/showForces=false 时确实只跳过更新，旧箭头冻结；且 recalc 阶段 force 计算未受 vecComp.showForces 约束，data 始终存在、activeIds 包含该实体，清理分支永不触发。全局 showVelocityVectors=false 时会因 groups 数组索引错位导致旧速度箭头被后续力箭头复用（而非单纯冻结）；力类型数量减少时多余 group 也从不隐藏。见 VectorRenderer.tsx:408/437/456/477。
> 5) 采样分配：属实。TrajectoryBuffer.getPoints 每次新建 Vector3[] 且每点 new Vector3（最多约 300 点），TrajectoryRenderer.tsx:95-98 的 push 也 new Vector3，108-114 每个采样还 new THREE.Color；30Hz 下每移动实体约 9000 Vector3/s 量级，GC 抖动真实存在。
> 6) 容量/越界部分失实：TrajectoryRenderer.tsx:66-67 容量 300 与 TrajectoryBuffer.ts:3-4 的 MAX_POINTS=600/MAX_AGE_SECONDS=10 确实不一致，注释仍写 5 秒（TrajectoryBuffer.ts:28）也属实（疑似 commit 4494676 只改了 Buffer 未同步 geometry）。但采样门槛 SAMPLE_INTERVAL=1/30 保证 10s 窗口最多约 301 点，越界仅边界一两点；且 three 0.174 的 WebGLRenderer 会把 drawEnd 夹到 position.count（node_modules/three/src/renderers/WebGLRenderer.js:786-797），BufferAttribute.setXYZ 对 Float32Array 的越界写入被静默忽略，因此不会出现“轨迹连向 (0,0,0) 的旧顶点”。真实影响是最近点可能被丢弃、容量与采样率存在隐式耦合，属潜在隐患而非已发生损坏。
> 
> 修复评估：建议的“useFrame 开头 if (!isRunning) return”若放在实体清理循环之前，会使暂停期间删除实体、重置或加载场景时旧轨迹线不被移除（当前代码每次 useFrame 都会清理），形成新的可见回归；必须把清理移到暂停判断之前或放进 effect。“多实体轨迹合并为一个 LineSegments”会使顶点数翻倍并增加按实体销毁复杂度，属可选性能项而非本 bug 必需。静态证据已足以定论（Rapier 包源码、three 源码与 R3F useFrame 实现均已核对），无需实际运行或 profiler。
>

</details>

### P4. [HIGH] 任一实体/环境变更都重渲染整棵 3D 树：context value 未 memo、实体渲染器未 memo、实体数组每次重建

- **类别**: react-reactivity
- **工作量**: M
- **状态**: PARTIAL（需运行时/profiler 复核）
- **涉及文件**: `frontend/src/components/Scene3D.tsx`、`frontend/src/components/EntityRenderer.tsx`、`frontend/src/store/entitySlice.ts`、`frontend/src/components/PropertyPanel.tsx`、`frontend/src/store/simulationSlice.ts`

**证据**

```text
Scene3D.tsx:180 订阅整个 entities Map；:186 const entityEntries = Array.from(entities.entries()) 在每次 Scene3D 渲染时执行（选中、播放/暂停、placement、环境参数变化都会触发），273-282 与 285-317 又各做一次 filter+map。Scene3D.tsx:267 的 <RigidBodyRefContext.Provider value={{ register, unregister, getRef }}> 每次渲染新建对象，所有消费者（EntityRenderer.tsx:38、ChartSampler、ForceFieldSystem、ConveyorBeltSystem、VectorRenderer、SpringRenderer、SpliceRenderer、FixedJointRenderer）都会重渲染。EntityRenderer.tsx:36 默认导出未使用 React.memo；:299-305 的 onContactForce={(payload) => setContactForce(entity.id, new Vector3(...))} 每次渲染新建函数，会命中 @react-three/rapier RigidBody/Collider 事件 effect 的依赖。PropertyPanel.tsx:96-98 的 Radix Slider onValueChange={([v]) => onChange(v)} 拖动时连续触发，entitySlice.ts:104-121 每次都生成新的 components Map、Entity 与 entities Map，Scene3D 订阅必然命中。
```

**影响**

拖动属性/环境滑杆、点选实体、增删实体时，单次输入就让 Scene3D 全树重渲染：上限 50 实体（entitySlice.ts:23）时每个 tick 产生 O(N) 次组件渲染和 2 次 Map 复制，并经未 memo 的 context value 传播到所有 EntityRenderer 的 RigidBody/Collider；inline onContactForce 还会让 Rapier 对每个 collider 重新 setActiveEvents、重写事件表。交互期掉帧与实体数线性相关。

**修复方案**

1) 先稳定 context：const ctxValue = useMemo(() => ({ register: registerRef, unregister: unregisterRef, getRef }), [registerRef, unregisterRef, getRef])；再 export default memo(EntityRenderer)（SpringRenderer/FixedJointRenderer/SpliceRenderer 同理）。注意两者缺一不可：只 memo 组件而 Provider value 每次新建，context 更新仍会绕过 memo 让全部消费者重渲染。2) 根治父级订阅：把实体渲染拆成独立 memo 组件（如 <EntitiesLayer/>），由它自己订阅 entities 与 selectedEntityId，Scene3D 不再订阅 entities，使光照/Grid/Stars/EffectComposer/Physics 配置/OrbitControls 脱离交互重渲染路径；更彻底可让每个 EntityRenderer 用选择器订阅 s.selectedEntityId === entity.id，选中变化只重渲染新旧两个实体。3) const entityEntries/普通/约束三份数组放进同一个 useMemo（deps=[entities]），一次遍历拆分，避免每次渲染 3 次遍历。4) const handleContactForce = useCallback(p => setContactForce(entity.id, scratch.set(p.totalForce.x, p.totalForce.y, p.totalForce.z)), [entity.id])，模块级 scratch Vector3 可安全复用（contactForceStore.setContactForce 内部 clone）；但需修正发现中的描述：这只避免 useRigidBodyEvents effect 重订阅，并不会逐 collider 重跑 setActiveEvents——collider 事件 props 在 rapier 2.2 中会被 cleanRigidBodyPropsForCollider 剔除，且本项目 collider 元素被 useMemo/AnyCollider memo 固定。5) 滑杆节流而非仅 commit：PropertyPanel 的 Radix Slider 可用 onValueCommit 或 rAF/50ms 节流；EnvironmentPanel 是原生 input[type=range]，需本地 state + pointerup/change-end 或节流；仅 commit 写入会推迟 3D 预览，建议节流。6) 环境值订阅上移：EntityRenderer 自身订阅 restitutionScale/drag 是环境滑杆仍让所有实体重渲染的原因；可改为由单一订阅层经 props 下发，或依赖已有的 imperative 同步 effect（EntityRenderer:64-98 已用 setRestitution/setFriction/setLinearDamping）。7) 修复后用 React Profiler + 运行中点击选中实体验证：应消除未变更实体的重渲染，并确认不再出现刚体速度被 setLinvel 写回初值的副作用。

<details><summary>验证记录（点击展开）</summary>

> 核心结论成立但有一处机制错误。逐行核实：Scene3D.tsx:180 确实订阅整个 entities Map，:186 每次渲染都执行 Array.from(entities.entries())（注释"仅在 entities 变化时重建"不实），:273-282 与 :285-317 每次渲染各做一次 filter+map；selectedId/isRunning/placement/gravity/restitutionScale 均被订阅，选中、播放暂停、放置、部分环境参数变化确会触发整树重渲染。:267 的 Provider value 是每次新建的对象字面量（register/unregister/getRef 本身是稳定 useCallback），context 值变化会绕过 memo 强制所有消费者重渲染；消费者已核实包括 EntityRenderer:38、ChartSampler:36、ForceFieldSystem:43、ConveyorBeltSystem:46、VectorRenderer:160、SpringRenderer:73、SpliceRenderer:27、FixedJointRenderer:157（TrajectoryRenderer:21 也消费，发现中漏列）。EntityRenderer:36 确未 memo；PropertyPanel:96-98 确为 Radix Slider（ui/slider.tsx 封装 radix-ui），拖动会连续 onValueChange；entitySlice.ts:104-121 每次更新确实新建 components Map、Entity 与 entities Map，MAX_ENTITIES=50 属实。错误点在 onContactForce 的传播路径：核对 @react-three/rapier 2.2.0 源码（node_modules/@react-three/rapier/dist/react-three-rapier.esm.js），cleanRigidBodyPropsForCollider 的排除表（L204）已剔除 onContactForce 等事件 props，collider 的 useColliderEvents 依赖的是剔除后的 mergedProps；且本项目 collider JSX 由 EntityRenderer 的 useMemo 缓存、AnyCollider 本身 memo、RigidBody 的 contextValue 以 getRigidBody 为依赖保持稳定，因此 inline onContactForce 不会让每个 collider 重新 setActiveEvents，只会命中 useRigidBodyEvents 的 effect 依赖（L1268-1293），每次重渲染对该 RigidBody 在 events 表做一次 delete+set（O(1)/实体）。另，修复里"memo(EntityRenderer)"对"环境参数变化"无效：EntityRenderer.tsx:47-48 自己订阅了 environment.restitutionScale 与 drag，环境滑杆变化会直接让每个实例重渲染，与父级是否 memo 无关。支持 high 的补充实证：EntityRenderer 每次渲染都会生成新的 RigidBody 子元素，React.memo(RigidBody) 必然失效，其 useUpdateRigidBodyOptions 的 effect（依赖每次重建的 flat 数组，L1258-1266）会重跑 mutableRigidBodyOptions，即 setLinvel/setAngvel/setLinearDamping/setBodyType——运行中点击选中实体可能把所有刚体速度/阻尼/bodyType 写回 ECS 初值，这是比掉帧更严重的副作用，但可见影响需运行确认。
>

</details>

### P5. [MEDIUM] 渲染循环与画布生命周期缺少统一策略：暂停/隐藏/弹窗仍整帧渲染，建造器叠加多上下文，WebGL 预检与上下文丢失无兜底

- **类别**: render-performance
- **工作量**: M
- **状态**: PARTIAL（需运行时/profiler 复核）
- **涉及文件**: `frontend/src/components/Scene3D.tsx`、`frontend/src/components/dock/DockShell.tsx`、`frontend/src/components/dock/panels.tsx`、`frontend/src/components/ObjectBuilder.tsx`、`frontend/src/components/TrackBuilder.tsx`、`frontend/src/store/uiSlice.ts`、`frontend/src/components/App.tsx`、`frontend/src/components/ErrorFallback.tsx`、`frontend/src/main.tsx`、`frontend/src/components/ProfilePreview.tsx`

**证据**

```text
（合并：Canvas frameloop、dock 隐藏、建造器多画布、WebGL 预检、上下文丢失五条）Scene3D.tsx:230-248 未设 frameloop，R3F 9.6.1 默认 always（node_modules/@react-three/fiber/dist/events-b389eeca.esm.js:15603）；Physics 的 paused={!isRunning}（:262）只暂停物理步进，store 初始 isRunning=false（src/store/simulationSlice.ts:73），全 src 无 invalidate()。停靠面板隐藏时 dockview-react 用 createPortal 保持 React 组件挂载（node_modules/dockview-react/dist/cjs/react.js:138），Canvas 不卸载；Stars speed 0.5（Scene3D.tsx:251）与 Grid/Gizmo 常驻。ObjectBuilder.tsx:347-352 与 TrackBuilder.tsx:778-794 的预览 Canvas 未设 dpr/frameloop/gl，默认 dpr [1,2]、always、antialias、high-performance；两个 DialogContent 有 backdropFilter blur(10px)，uiSlice.ts:113-116 的 open 动作不互斥，App.tsx:110-113 的 KeyB 可在 TrackBuilder 打开时再开 ObjectBuilder；实测 3 个 dialog/预览同时存在时共 3-4 个 WebGL context、3 个 rAF。另 App.tsx:59-67 的预检接受 webgl2 || webgl，但 three 0.174 只创建 WebGL2，R3F 内部 ErrorBoundary 吞掉错误后渲染 null，WebGL1-only 设备进入 ready 但视口永久空白（探针 context 也未释放）；全 src 无 webglcontextlost/restored 监听，上下文丢失后 rAF/物理继续、无提示无恢复路径（实测丢失后 draw calls 归零而 rAF 计数上升）。
```

**影响**

暂停、空场景、视口被其他 tab 遮挡、建造器弹窗打开时 GPU 仍持续执行阴影、半浮点多重采样后处理和整屏 Bloom；中端移动/高 DPI 屏掉帧、发热、显存压力，并提高上下文丢失概率。WebGL1-only 环境看到完整应用外壳但 3D 视口空白；永久丢失时画面冻结/黑屏且物理仍在推进，用户无任何恢复入口。

**修复方案**

1) 主 Canvas 改 frameloop={isRunning ? 'always' : 'demand'}，并显式 invalidate：订阅 entities/selectedEntityId/showDebug/resetCounter/placement 及连接模式变化；OrbitControls 由 drei 自行 invalidate；PlacementGhost 的 pointermove/wheel 与落位/取消需手动 state.invalidate()（或 placement 激活时保持 always）。注意 demand 下 Stars 静止。2) 用 panel.api.onDidVisibilityChange（dockview 暴露该事件）或 IntersectionObserver 判断视口不可见，暂停渲染（frameloop='never' 或 demand）与可选物理暂停。3) 预览 Canvas 统一 dpr={1}、gl={{antialias:false, powerPreference:'low-power'}}；frameloop='demand' 会冻结其 useFrame 自转，需在交互时 invalidate 或接受静态预览。4) uiSlice 的 openObjectBuilder/openTrackBuilder 互斥（各自关闭对方），弹窗打开时主画布暂停或降级；可另在暂停时 gl.shadowMap.autoUpdate=false + needsUpdate。5) WebGL 预检只接受 webgl2（与 three 0.174 一致），用 WEBGL_lose_context 释放探针，失败直接渲染 ErrorFallback；外层 ErrorBoundary 不能捕获 renderer 创建失败（异步 configure 未被 await/catch），不要用它兜底该路径（可另用于场景子组件错误）。6) 新增 ContextGuard：在 gl.domElement 上监听 webglcontextlost/restored（three 虽已 preventDefault 并自动恢复，但应用需暂停模拟、setFrameloop('never')/恢复、显示带"重新加载"的横幅）。7) 删除未被引用的 ProfilePreview.tsx（死代码清理，不是性能修复）。

<details><summary>验证记录（点击展开）</summary>

> 逐行核对后，主证据基本属实，但有机制、计数与修复方案上的错误，故判 PARTIAL。
> 
> 已确认：
> 1) Scene3D.tsx:230-248 的 Canvas 确无 frameloop；已安装 @react-three/fiber 9.6.1 默认 frameloop='always'（events-b389eeca.esm.js:15603）、dpr [1,2]、antialias:true、powerPreference:'high-performance'；全 src grep 不到 invalidate()；simulationSlice.ts:73 初始 isRunning=false；@react-three/rapier 的 paused 只跳过 world.step（react-three-rapier.esm.js:870/1086-1090），暂停时仍整帧渲染 2048² 阴影、EffectComposer 默认 multisampling=8/HalfFloatType、整屏 Bloom 和 Stars 的 useFrame 动画（Stars.js:75），"暂停仍整帧渲染"成立。
> 2) ObjectBuilder.tsx:347、TrackBuilder.tsx:778 的预览 Canvas 确未配置 dpr/frameloop/gl；两处 DialogContent 均有 backdropFilter blur(10px)；uiSlice.ts:113-116 的 open 动作不互斥；App.tsx:110-113 的 KeyB 是 window 监听且只过滤输入控件，TrackBuilder 打开时再开 ObjectBuilder 可行。
> 3) dockview-react 7.0.4 的 react.js:138 确是 createPortal，portal 存于根状态并无条件渲染（dockview.js:64/283），默认 renderer 'onlyWhenVisible'（dockviewComponent.js:472）只把内容 DOM 移出文档而不 dispose portal，故 React 树不卸载、Canvas 不卸载、R3F 自己的 rAF 继续，这一条成立。
> 
> 需修正：
> (1) "R3F 内部 ErrorBoundary 吞掉错误后渲染 null" 机制错误：WebGLRenderer 在 CanvasImpl 的异步 configure() 中创建（react-three-fiber.esm.js），构造失败是未处理的 Promise rejection；ErrorBoundary 只包 root.render 的场景子树，捕不到该错误，且外层 ErrorBoundary 也兜不住这条路径。但结论仍成立：three 0.174 只请求 'webgl2'（WebGLRenderer.js:251），WebGL1-only 设备外壳 ready、视口空白。
> (2) "3-4 个 WebGL context" 不成立：ProfilePreview.tsx 全仓无引用（仅自身定义），不可能挂载；实际同时最多 3 个（主画布+两个弹窗），且弹窗关闭时 R3F unmount 会 forceContextLoss（events-b389eeca.esm.js:15873）主动释放。
> (3) "无恢复路径" 过头：three 自身在 canvas 上注册 webglcontextlost/restored，丢失时 preventDefault、恢复时重建上下文（WebGLRenderer.js:245-246, 667-694）；真正缺的是应用层暂停物理与用户提示。three 丢失时 render 提前返回（:1149），与"draw calls 归零而 rAF 继续"一致。
> (4) fix 有缺口：切 demand 后 PlacementGhost 在原始 pointermove/wheel 里直接改 group.position（PlacementGhost.tsx:90-116），不触发 invalidate，暂停态虚影放置会不跟随鼠标；Stars 也会在暂停时静止。drei OrbitControls 会自行 invalidate（OrbitControls.js:41）、rapier 运行时每物理步 invalidate，方案总体可行。
> 
> 严重度：正常流程无功能性损坏，代价主要是默认暂停态的持续 GPU/电量消耗，多上下文为弹窗期瞬时开销，WebGL1-only 与上下文丢失属低频且部分被 three 自动恢复，故 high 降为 medium。
>
> 逐行核实后，主体事实成立：Scene3D.tsx:230-248 的 Canvas 未传 frameloop，R3F 9.6.1 在 configure 中默认 'always'（node_modules/@react-three/fiber/dist/events-b389eeca.esm.js:15603）；全 src 确无 invalidate()；simulationSlice.ts:73 初始 isRunning=false，Physics 的 paused 只停 Rapier 步进，暂停/空场景仍每帧执行 2048 阴影（three shadowMap.autoUpdate 默认 true）+ EffectComposer 默认 8x MSAA/HalfFloat/Bloom（@react-three/postprocessing 3.0.4 源码确认）；ObjectBuilder.tsx:347 与 TrackBuilder.tsx:778 预览 Canvas 未设 dpr/frameloop/gl，默认 dpr[1,2]、antialias、high-performance、always；uiSlice.ts:113-116 两个 open 动作不互斥，App.tsx:110-113 KeyB 无条件 openObjectBuilder，可在 TrackBuilder 打开时叠出第二个预览 Canvas（CreationDock 被模态遮挡，主要靠该快捷键路径），连同主画布共 3 个 context（若预检探针未 GC 则 4）；dockview-react 7.0.4 用 createPortal 渲染面板，onlyWhenVisible 只摘除 DOM，ReactPart 仅在面板 dispose 时卸载，因此视口被叠成 tab 隐藏时 React 树不卸载、Canvas 继续渲染；checkWebGL 接受 webgl1，而 three 0.174 只创建 webgl2（build/three.module.js:14442），WebGL1-only 设备会进入 ready 但视口空白；src 确无 ErrorBoundary 与 webglcontextlost/restored 监听。但证据细节与修复有多处错误：(1) R3F 用单一全局 rAF loop 遍历 _roots（dist loop() 实现），不是每个 Canvas 一个 rAF，“3 个 rAF”不成立（另只有 FpsTracker 自己的 rAF）。(2) WebGL1 空白并非“R3F 内部 ErrorBoundary 吞掉错误后渲染 null”：失败发生在 async configure() 内 new THREE.WebGLRenderer，属于未捕获 Promise rejection；Canvas 内 ErrorBoundary 只处理子组件渲染错误并会向 CanvasImpl 外 rethrow，不处理 configure 失败。(3) “无恢复路径”过头：three 已内部注册 webglcontextlost/restored，lost 时 preventDefault 并让 render 早退，restored 时 initGLContext 自动恢复（three.module.js:15025-15055、15507），缺的只是 App 层提示、暂停模拟与永久丢失时的重建入口；fix 里再 preventDefault 属冗余。(4) ProfilePreview 全 src 无引用，是死代码，删除它不改变 context 数量；“3-4 个 context”远低于浏览器约 16 的上限，不构成上下文耗尽风险。(5) 后台标签页由浏览器自行节流/暂停 rAF（App 已额外 pause 物理），“隐藏仍整帧渲染”只适用于 dock 内被遮挡的视口，不适用于后台 tab。(6) 修复有回归风险：demand 模式下 Stars 的 useFrame 自转会冻结、PlacementGhost 的 pointermove/wheel 直接改 group.position 而不 invalidate 会不刷新、预览自转 mesh 同理；在 'never' 下 R3F 的 invalidate 直接 return，恢复顺序需注意；FpsTracker 统计 rAF 而非真实渲染帧，改 demand 后 FPS 显示会失真。综合看方向正确、问题真实，但细节与严重度需修正。
>

</details>

### P6. [MEDIUM] 场景快照/导出丢失 trail/vector 视觉开关，导入校验不执行组件 schema，损坏实体静默消失或“看得见、撞不到”

- **类别**: correctness
- **工作量**: M
- **状态**: PARTIAL
- **涉及文件**: `frontend/src/utils/sceneSerializer.ts`、`frontend/src/utils/sceneValidation.ts`、`frontend/src/store/snapshotSlice.ts`、`frontend/src/ecs/Entity.ts`、`frontend/src/components/App.tsx`、`frontend/src/utils/sceneSerializer.test.ts`、`frontend/src/ecs/components/Material.ts`

**证据**

```text
（合并：快照 trail/vector 丢失、导入 schema 未执行、未知 collider.shape 三条）导出链路 sceneSerializer.ts:62-65 遍历组件时 if (type === 'trail' || type === 'vector') continue;，导出 JSON 中根本没有这两个组件；快照链路 snapshotSlice.ts:68-79 保存了全部组件，但 App.tsx:228-241 加载时重新走 deserializeScene，而两处 KNOWN_COMPONENT_TYPES（sceneValidation.ts:351、sceneSerializer.ts:38-40）都不含 trail/vector，sceneValidation.ts:470-477 以“未知组件类型”delete，createEntity（Entity.ts:32-38）补回默认 {visible:true}/{showVelocity:true,showForces:true}。运行时复现：快照含 trail.visible=false、vector 双 false 时 deserializeScene 返回 success=true，warnings 被 App.tsx:239-244 丢弃，恢复后全部变 true。另 sceneValidation.ts:354-358 的 _SceneEntitySchema 对组件使用 z.record(z.string(), z.any())，sceneValidation.ts:440 只 safeParse(SceneSchema)，严格 EntitySchema/ComponentSchema 只挂在未被生产代码调用的 EntitySchema 上；缺 material 的实体 success=true，EntityRenderer.tsx:116-120 因 !material 整个 return null（EntityList 仍列出）；非法 roughness/metalness 原样传入；未知 collider.shape 通过校验后 renderGeometry 默认球体（:244-245）而 renderCollider 返回 null（:182-183）。测试把丢失写成期望：sceneSerializer.test.ts:52-56 断言 trail 为 undefined。
```

**影响**

用户逐个实体关闭的“显示轨迹/显示矢量”在保存快照→加载后全部回到默认开启，导出再导入同样丢失且无警告；缺 material 或材质字段类型错误、越界的实体导入显示成功、列表中存在，但 3D 中既无网格也无物理体，物体凭空消失；未知形状显示为半径 1 的球却没有 collider，会直接穿过其它物体。

**修复方案**

1) 保持 serializeScene 的 trail/vector 排除（D-01-01 已锁定，不要按原 fix 改成无条件导出）。若希望快照保真：把 'trail'/'vector' 加入 sceneValidation.ts 与 sceneSerializer.ts 两处 KNOWN_COMPONENT_TYPES，并在 ComponentSchema 中补 TrailSchema/VectorSchema（或在快照反序列化后将 snapshot.data 中的 trail/vector 合并回实体），导出与预设 JSON 格式保持不变。2) 在 validateSceneJSON 中按组件键逐个执行 ComponentSchema，而不是只执行 EntitySchema（EntitySchema 不要求 material/rigidBody/collider）：常规实体强制 transform+rigidBody+collider+material；forceField 实体强制 transform+forceField；约束实体强制 constraint（无 transform，用独立 schema）；违规按 D-01-02 容错语义「warn + 跳过该实体」或显式回填默认材质，roughness/metalness clamp 到 0..1，颜色做格式校验，未知 collider.shape 拒绝/跳过并写 warning，而不是渲染默认球体却无碰撞。3) App.tsx:239-244 快照成功分支把 result.warnings 交给 SceneBanner（PresetSelector.tsx:138-151 同样丢弃 warnings，一并修）。4) EntityRenderer 若保留防御分支，使用含 color 的 FALLBACK_MATERIAL 并与碰撞分支保持一致；更稳妥的是在导入阶段保证 material/rigidBody/collider 不变量。5) 补充测试：快照形态往返断言 trail.visible=false、vector.showVelocity/showForces=false 被保留，以及缺 material、未知 collider.shape 的导入行为。

<details><summary>验证记录（点击展开）</summary>

> 逐行核实后：证据引用基本准确，但把「已锁定的设计决策」与真实缺陷混在一起，且严重度偏高。准确部分：(1) sceneSerializer.ts:62-65 确实在导出时跳过 trail/vector；snapshotSlice.ts:68-79 保存全部组件；App.tsx:228-245 把快照包装成 SceneData 后走 deserializeScene；两处 KNOWN_COMPONENT_TYPES（sceneValidation.ts:351、sceneSerializer.ts:38-40）均无 trail/vector，validateSceneJSON 在 470-477 以「未知组件类型」delete，createEntity（Entity.ts:32-38）再补 {visible:true}/{showVelocity:true,showForces:true}，因此快照里 trail.visible=false 加载后确实回到 true。(2) App.tsx:239-244 成功分支只丢弃 warnings，只有失败时才把 errors 交给 addWarning。(3) sceneValidation.ts:354-358 用 z.record(z.string(), z.any())，440 只 safeParse(SceneSchema)；EntitySchema/ComponentSchema 仅被 sceneValidation.test.ts 引用，生产路径从未执行组件级 schema。(4) 缺 material 的实体可通过校验（只检查 transform），EntityRenderer.tsx:117-120 因 !material 整体 return null，而全项目只有 EntityRenderer 创建 RigidBody，EntityList.tsx:38-47 仍列出该实体，故它确实「既无网格也无物理体」。(5) 未知 collider.shape 在 renderGeometry 走 :244-245 默认半径 1 球体，renderCollider 走 :182-183 返回 null（有 faces 时 computeFaceColliders 也返回 []），形成「看得见、撞不到」。(6) sceneSerializer.test.ts:52-56 断言 trail/vector 为 undefined。但以下判断有误：导出排除 trail/vector 是已锁定决策 D-01-01（01-01-PLAN Test 1 及「反序列化时不覆盖它们（保持工厂默认值——trail visible=true…）」明确写明），该测试就是按决策写的，不属于「把 bug 写成期望」；快照加载回默认值同样沿用同一反序列化约定（快照保存了它们属于冗余而非被违反的契约），最多是产品/UX 不一致，不应以 high 计。真正成立的是导入校验缺口：缺少 material/rigidBody/collider 或未知 shape 的 JSON 会 success=true 导入，然后静默消失或视觉-碰撞不一致；但触发条件限于手工编辑、损坏或跨版本 JSON，正常建造/导出/预设流程不受影响。修复也有细节错误：EntitySchema 本身只要求 transform，并不要求 material/rigidBody/collider，仅执行它修不好「缺 material」；约束实体没有 transform，直接套 EntitySchema 会被 refine 误杀，需独立 schema。
>

</details>

### P7. [MEDIUM] 程序化几何与 Shader 材质从不 dispose：删除/改参数/拖滑杆持续泄漏 GPU 显存

- **类别**: memory-leak
- **工作量**: S
- **状态**: PARTIAL
- **涉及文件**: `frontend/src/components/EntityRenderer.tsx`、`frontend/src/components/ForceFieldRenderer.tsx`、`frontend/src/components/PropertyPanel.tsx`、`frontend/src/components/TrackBuilder.tsx`

**证据**

```text
（合并：primitive 几何未 dispose 与 RadialSphere 材质未 dispose 两条）EntityRenderer.tsx:213-222 在 useMemo 中 new ConvexGeometry(points) 后以 <primitive object={...} attach='geometry'> 挂载；:223-243（arc）和 :250-271（doubleArc，一次两个）同样 new ExtrudeGeometry 并经 primitive/geometry prop 挂载。R3F 9.6.1 明确不自动释放 primitive：removeChild 排除 child.type !== 'primitive'（node_modules/@react-three/fiber/dist/events-b389eeca.esm.js:15218-15223），swapInstances 也只对非 primitive 调 disposeOnIdle（:15271），替换 geometry prop 时旧对象不会 dispose；src/main.tsx:7 的 StrictMode 在开发环境双调用 useMemo，首份几何直接泄漏。PropertyPanel.tsx:432-437 每个滑杆 tick 都用 { ...collider.params, [key]: val } 生成新 params，触发上述 useMemo 以输入频率重建。ForceFieldRenderer.tsx:172-197 的 RadialSphere 用 useMemo 创建 ShaderMaterial（deps [color,range,position]）和 MeshBasicMaterial（deps [color]），经 material prop 挂载且无 dispose effect；material prop 不属于 R3F fiber 树，Mesh 没有 dispose 方法，旧材质不会被释放；PropertyPanel.tsx:528-531/578-593 每次滑块/输入变化都写 store。相邻 TrackBuilder.tsx:232-238、ForceFieldLines.tsx:344-348 已正确 dispose，EntityRenderer/RadialSphere 是例外。
```

**影响**

每次删除 convexProfile/arc/doubleArc 实体、重置/重载场景、拖动尺寸滑杆都会泄漏一块显存；反复编辑后显存单调增长，最终触发 WebGL context loss 与卡顿，JS GC 不会释放 GPU buffer。拖动 range/position、切换电荷、删除力场也会累积 ShaderMaterial/program 引用，JS 堆和渲染器属性随编辑时长增长。

**修复方案**

按真实可达路径修：(1) 在 EntityRenderer 中把 convexProfile/arc 的 primitive 几何与 doubleArc 的 inner/outer 几何统一改为"构建器返回 geometry 对象 + useEffect(() => () => geo.dispose(), [geo])"（与 TrackBuilder.tsx:232-238 同一已验证模式；doubleArc 两个几何都要 dispose），不要依赖 <primitive dispose> 或 R3F 自动释放；主要泄漏路径是删除实体与重置/载入场景，滑杆不在其中。(2) RadialSphere 最小修复：为 material 与 glowMaterial 各加 useEffect(() => () => mat.dispose(), [mat])，即可覆盖 deps 变化与卸载。可选优化（非必需）：ShaderMaterial 用 useMemo deps=[] 创建一次，在 useLayoutEffect 中更新 uniforms.uColor（用 copy 写入新建 Color，不要直接引用共享 COLORS 常量）/uRadius/uCenter，球体改用单位 geometry + mesh.scale={range}（只缩放大球，别把 0.15 的发光球一起缩放），glowMaterial 用 color.copy；scale 方案下 shader 的 dist/uRadius 仍等价，但需 useLayoutEffect 避免一帧滞后。(3) 公共 useProceduralGeometry 需支持一次返回多个 geometry（doubleArc），deps 用 params 对象身份；补 spy dispose 测试覆盖 unmount 与 deps 变化。该修复无回归风险；开发模式 StrictMode effect 重放会让几何/材质提前 dispose 一次并在下一帧重新上传，这是现有 TrackBuilder 模式已有的行为。

<details><summary>验证记录（点击展开）</summary>

> 核心缺陷成立、主要行号引用准确，但触发频率、资源影响与一条证据有明显夸大/错误。(1) 已核实：d:/cty/my_code/physics4/frontend/src/components/EntityRenderer.tsx:213-222（convexProfile：new ConvexGeometry → <primitive attach=geometry>）、:223-243（arc：new ExtrudeGeometry → primitive）、:250-271（doubleArc：inner/outer 两个 ExtrudeGeometry 经 geometry prop 挂载）全部无 dispose；ForceFieldRenderer.tsx:172-197 的 RadialSphere 在 useMemo 中创建 ShaderMaterial（deps [color,range,position]）与 MeshBasicMaterial（deps [color]），通过 material prop 挂载且无清理 effect。对照已安装 @react-three/fiber 9.6.1 的 dist/events-b389eeca.esm.js：removeChild 第 15223-15224 行仅在 child.type !== 'primitive' 时 disposeOnIdle（primitive 被明确排除）；swapInstances 第 15271 行同样跳过 primitive；applyProps 对 geometry/material prop 只是赋值替换，不 dispose 旧对象。因此删除 arc/doubleArc/convexProfile 实体、resetEntities（App.tsx:105/161）、SceneLoader 载入场景时几何确实泄漏，双弧的 geometry prop 旧对象也不会释放。TrackBuilder.tsx:232-238/368-370、ForceFieldLines.tsx:343-349、ObjectBuilder/PlacementGhost/ProfilePreview 正确 dispose 的对照也属实。(2) 但"拖动尺寸滑杆以输入频率重建程序化几何"不成立：PropertyPanel.tsx:1215-1285 的尺寸滑杆只覆盖 sphere/cuboid/cylinder，这三类在 EntityRenderer.tsx:188-212 是声明式 <sphereGeometry>/<boxGeometry>/<cylinderGeometry>，args 变化时由 R3F swapInstances 的非 primitive 分支正确 dispose，不会泄漏；arc/doubleArc/convexProfile 在 PropertyPanel 中没有任何参数编辑入口（仅 TrackBuilder 在提交时创建实体，其预览几何已 dispose），collider.params 只在创建时写入。实际泄漏是一次性的删除/重置/载入，单次几十 KB 量级，长期频繁切场景/删轨道可累积，但"显存单调增长最终触发 WebGL context loss"缺乏依据。(3) StrictMode 证据错误：d:/cty/my_code/physics4/frontend/src/main.tsx:7 确有 StrictMode，React 19 开发模式会双调用 useMemo 工厂，但被丢弃的第一份几何从未提交给 reconciler、从未上传 GPU，只是可被 GC 的 JS 垃圾；且 StrictMode 的 effect 重放不会触发 R3F removeChild，不构成持久 GPU 泄漏。(4) RadialSphere 材质的资源影响被夸大：material prop 替换后旧材质成为 JS 垃圾（renderer.properties、bindingStates 均为 WeakMap 可回收），相同 shader 字符串在 WebGLPrograms 的 cacheKey 相同、program 被共享，usedTimes 增长但 GPU program 数量不增长且无纹理，属于资源管理不规范与分配抖动，而非"显存单调增长"。(5) PropertyPanel.tsx:432-437/528-531/578-593 的引用准确，但对标准几何只是触发声明式重建（R3F 会 dispose），真正驱动材质重建的是力场 range/position/charge 编辑。
>

</details>

### P8. [MEDIUM] arc/doubleArc 视觉轮廓与碰撞楔块独立采样：接触面与可见面偏差达 8.6/10cm，低分段通道窄于名义值

- **类别**: visual-consistency
- **工作量**: M
- **状态**: PARTIAL
- **涉及文件**: `frontend/src/ecs/arcGeometry.ts`、`frontend/src/ecs/doubleArcGeometry.ts`、`frontend/src/ecs/faceGeometry.ts`、`frontend/src/components/EntityRenderer.tsx`、`frontend/src/components/TrackBuilder.tsx`

**证据**

```text
arc：碰撞段数 segments = Math.max(3, Math.round(params.segments ?? 12))（arcGeometry.ts:13、69），视觉 arcSectorOutline(params, arcSteps=24)（:93-108），EntityRenderer.tsx:225-230 与 TrackBuilder.tsx:200-205 都未传第二参。取 UI 允许的 innerR=10、arcAngle=180°（TrackBuilder.tsx:839-840），碰撞半段角 7.5°，楔块弦中点半径 10·cos7.5°=9.9145，视觉 24 步在 7.5° 处恰有半径 10 的顶点，偏差 85.5mm；外表面 R=12 时 12(1−cos7.5°)=102.7mm；默认 innerR=3/90° 也有 6.4/7.5mm。doubleArc：segments 默认 48（doubleArcGeometry.ts:57），外壁 rOut=innerR+channelGap+clearance、rOutCirc=rOut/cos(delta)（:62-65），碰撞 skin 从 rOutCirc 起（:81-90），视觉 doubleArcBandOutlines 却用 arcSectorOutline 的理想圆采样（:99-115，arcSteps=max(48,segments)）。默认 innerR=3/gap=0.6：碰撞接触弦 3.612 vs 视觉 48 边形弦 3.604，差 7.7mm；innerR=10/gap=2：rOut=12.04、rOutCirc=12.066>rOut+ARC_SKIN=12.06（skin 内外半径次序翻转），差约 20mm；segments=8、gap=0.6 时有效通道最小宽度 (gap+ε+ARC_SKIN)·cos(π/8)=0.5839m < 0.6m，违反“通道宽度处处 ≥ 名义值、永不夹球”。此外每个 doubleArc 默认拆成 48 段×4 楔块=192 个 ConvexHullCollider（doubleArcGeometry.ts:55-92、faceGeometry.ts:179-190、EntityRenderer.tsx:125-151）；EntityRenderer.tsx:83-98 的同步 effect 依赖 restitutionScale/drag/params，每次属性变化都重新 computeFaceColliders 并产生新 Float32Array，rapier 的 AnyCollider 以 args 引用为重建依赖（react-three-rapier.esm.js:1369-1376），拖环境滑杆会销毁重建全部 collider。
```

**影响**

球在 arc 内侧浮起/外侧陷入可达 8.5-10.3cm，滚动接触点与画面不一致并出现周期性台阶；doubleArc 紧配球视觉上陷入外壁 7.7-20mm，低分段时通道窄于名义内径会卡死；创建/删除/拖质量或摩擦滑杆会重建最多 192 个 WASM collider，产生可感知卡顿并重置接触流形。

**修复方案**

修正版修复（按优先级）：
A. 单一几何源（真正消除偏差）：arc 视觉 Shape 直接从 computeArcWedges 的楔块边界取点——内边界=内壳楔块顶点半径 innerR（其弦即碰撞接触面），外边界=主体楔块顶点半径 innerR+thickness；doubleArc 视觉外环带内边界必须取外壳楔块的实际内边界顶点（正常情形 rOutCirc，修复 flip 后同），外边界取 rOut+thickness；不能把 bandInnerR 设为 rOutCirc 后复用 arcSectorOutline（会把外表面整体平移 thickness，造成 5.8mm 新偏差）。EntityRenderer、TrackBuilder 预览、MasterPreviewMesh 三处共用同一构造；arcSteps===segments 只是该方案的推论，视觉会变成与碰撞同段数的多边形。
B. 先修复 doubleArc 外接弦退化：令外壳外半径 = max(rOut+ARC_SKIN, rOutCirc+ARC_SKIN)（或断言 rOutCirc ≤ rOut+ARC_SKIN 并按 rOut(1/cosδ−1) 放大 ARC_SKIN），保证 r0<r1 且接触弦中点恒为 rOut；否则默认 48 段大半径时视觉偏差 20mm，segments≤8 时通道 0.5839m 会夹球。
C. 段数策略：不要只靠提高共同段数消除偏差（共享边界才是关键；innerR=10 时 5° 步长仍有 9.5mm 矢高）；若为视觉平滑把两侧统一提高到 24/32/48，注意 collider 数按 2×segments（arc）/4×segments（doubleArc）增长（180°/5°=36 段→72 楔块），需与性能预算权衡。
D. 性能：renderCollider memo 依赖收窄为 [shape, params, faces]，把 friction/restitution/restitutionScale 从 memo 移除并统一由现有 imperative effect 写入（避免旧 props 覆盖）；用 WeakMap/useMemo 按 params 缓存 computeFaceColliders；同步 effect 只缓存 faceId 列表，不再每次重算 192 个楔块；faces 为空时跳过。修正发现中的归因：mass/drag 滑块不会重建 collider（mass 只在 effect 依赖、drag 不在 memo），真正重建来自 restitution/friction/faces/restitutionScale，且相关滑杆在 isRunning 时 disabled，影响限于暂停编辑。
E. 测试：补视觉边界与碰撞边界一致性断言（segments=8/10/48；innerR=10/arcAngle=180；innerR=10/channelGap=2），以及按碰撞多边形计算的最小通道宽度 ≥ 名义 gap 的断言（8 段应失败、10 段临界、48 段通过）。

<details><summary>验证记录（点击展开）</summary>

> 核心几何问题真实、引用基本准确，但性能子项有事实错误、低分段场景 UI 不可达、严重度被高估。逐项核实：(1) arcGeometry.ts:13/69 确认 segments 默认 12 且 Math.max(3,...)；arcSectorOutline 默认 arcSteps=24（:93）；EntityRenderer.tsx:225 与 TrackBuilder.tsx:200（及 :335 母版预览）都不传第二参。复算：180°/12 段 innerR=10 的碰撞弦中点 9.91445，视觉 24 边形在 7.5° 处恰为半径 10 顶点，差 85.55mm；外表面 R=12 差 102.66mm；默认 90°/innerR=3 为 6.42mm（外 3.5m 为 7.49mm）。成立。(2) doubleArcGeometry.ts:57/62-65/85 确认 rOut 含游隙、rOutCirc=rOut/cosδ、外壳从 rOutCirc 起；doubleArcBandOutlines 用 arcSectorOutline 理想圆采样（:99-115，arcSteps=max(48,segments)）。默认 48 段 3.612 vs 视觉 3.60427，差 7.73mm；innerR=10/gap=2 时 rOutCirc=12.06583>rOut+ARC_SKIN=12.06，外壳半径次序翻转，接触面落到 rOut+ARC_SKIN 的弦，与视觉 rOut 差约 20mm；segments=8 时 (gap+ε+SKIN)cos(π/8)=0.58389<0.6。成立。doubleArc 默认 4×48=192 个 ConvexHullCollider（faceGeometry.ts:181+EntityRenderer.tsx:147）属实。(3) 错误一：mass 不在 renderCollider memo 依赖（EntityRenderer.tsx:185 只有 shape/params/faces/friction/restitution/restitutionScale），只在同步 effect 依赖（:100）；拖质量只会触发 effect 重算 192 个 Float32Array 并逐 collider 调用 setRestitution/setFriction，不会销毁重建；drag 也不在 memo。真正重建由 restitution/friction/faces/restitutionScale 触发，且该重建的 args 来自 :123-185 的 memo，不是 :83-98 effect（effect 里新建的数组被丢弃）。另外 PropertyPanel.tsx:289 与 EnvironmentPanel.tsx:146/162 在这些滑杆上 disabled={isRunning}，所以“重置接触流形”只在暂停编辑时发生，不会在模拟中发生。(4) 错误二：segments 从未被 UI 或 Entity 工厂写入（Entity.ts:295/317 均不传，TrackBuilder deriveCollider 不传，无任何 segments 输入控件），默认 12/48；segments=8 的 0.5839m 窄通道只有手改/导入场景 JSON 才可达，属潜在缺陷；默认 48 段在 UI 参数范围内通道始终 ≥ 名义值（flip 情形只会让通道变宽，不夹球）。(5) 严重度：默认参数偏差仅 6-8mm；85.5/102.7mm 需 innerR=10+180°+厚度 2 的 UI 极值；doubleArc 默认 7.7mm、极值 20mm；192 collider 重建发生在暂停编辑时。high 偏高，medium 更合理。(6) 修复方向可行但需修正：doubleArc 视觉外壁不能简单用 arcSectorOutline(bandInnerR=rOutCirc)，否则外边界也变成 rOutCirc+thickness（与碰撞主体外表面 rOut+thickness 差 5.8mm），应按外壳实际内边界+主体外边界手工构造；且必须先修复 flip。几何偏差与 collider 重建路径均可静态证实，不需运行时；profiler 仅用于量化暂停编辑卡顿。
>

</details>

### 未验证（低优先级，按严重度截断）

### U1. [HIGH] 传送带负速时箭头指向与滚动方向相反、暂停仍滚动，且每条带 5 个独立 mesh/材质未实例化

- **类别**: correctness
- **工作量**: M
- **状态**: UNVERIFIED
- **涉及文件**: `frontend/src/components/ConveyorBeltVisual.tsx`、`frontend/src/components/Scene3D.tsx`、`frontend/src/components/EntityRenderer.tsx`、`frontend/src/components/PropertyPanel.tsx`

**证据**

```text
ConveyorBeltVisual.tsx:28-39 每帧执行 accRef.current += speed * delta 并写 m.position.x；:43 在 speed<0 时把整个 group 设为 rotation=[0, Math.PI, 0]，而 :51 每个锥体固定 rotation=[0,0,-Math.PI/2]。负速时本地 x 递减，经 Y-π 旋转后世界位移变 +X；锥尖本地 +X 经同一旋转指向世界 -X，因此箭头与可视滚动方向相反。PropertyPanel.tsx:1328 允许 -20~20 m/s，负速是常用场景。useFrame 不读取 isRunning，Scene3D.tsx:262 的 paused={!isRunning} 只暂停物理，暂停后箭头继续滚动。另：:44-63 为 5 个 chevron 各渲染一个 mesh，每个 mesh 内联 coneGeometry 与 meshStandardMaterial，每条带 5 draw call、5 套材质（EntityRenderer.tsx:353-359 每条带挂一个，entitySlice.ts:23 实体上限 50，极端情况 250 个透明 mesh）。全 src 没有 prefers-reduced-motion/matchMedia 处理。
```

**影响**

负速传送带会把运动教学演示变成反例；暂停时带面物体静止而箭头仍在动，状态表达自相矛盾；5 个透明 mesh 带来额外 draw call、透明排序和每帧矩阵写入，多带场景成本叠加；前庭敏感用户无法关闭持续动画。

**修复方案**

删除 group 的 Y-π 旋转，改为按 speed<0 ? Math.PI/2 : -Math.PI/2 设置每个锥体的 rotation.z，保持位置积分的符号不变；用 const isRunning = useSimulationStore(s => s.isRunning) 门控，!isRunning || speed===0 时 useFrame 直接 return；用模块级共享 coneGeometry/material，进一步改为单个 THREE.InstancedMesh（5 个 instance，useFrame 只写 instanceMatrix 并置 needsUpdate）；通过 useReducedMotion（matchMedia）在减少动态时冻结为静止方向指示。

### U2. [HIGH] CameraFitter 只用 transform.position 且忽略 aspect：current-wire/arc/doubleArc 加载后被裁切，大场景又被 maxDistance 拉近

- **类别**: camera-framing
- **工作量**: M
- **状态**: UNVERIFIED
- **涉及文件**: `frontend/src/components/Scene3D.tsx`、`frontend/src/presets/current-wire.json`

**证据**

```text
Scene3D.tsx:100-114 只遍历 transform.position 做 box.expandByPoint，完全忽略 collider 尺寸；:125 仅 expandByScalar(1)；:132-134 用 maxDim 和垂直 fov 算 dist，不读 camera.aspect；:137-143 设相机后 ctrl.update()。Playwright 实测：加载 current-wire 同构场景（presets/current-wire.json:19,34：cylinder halfHeight=6 @ [0,3,0]，另一球 @ [3,3,0]）并 reset 后，相机被放到 [7.84,8.43,6.34]（aspect 0.598），导线 y=9 顶部投影 NDC y=1.65~1.66（>1），约 6m 导线被裁掉。单个 90° arc @ [0,2,0]（TrackBuilder.tsx:79-81 默认 arcAngle=90、thickness=0.5）拟合后相机 [2.53,4.17,2.53]，实际弧 AABB 投影 NDC x=[-3.04,15.68]、y=[1.32,15.44]；360° doubleArc 为 x≈[-8.6,81.7]、y≈[-4.0,32.1]，几乎全部出画。62m 跨度场景拟合距离约 130，但 Scene3D.tsx:362 的 OrbitControls maxDistance={80} 在 ctrl.update() 内把距离夹到 80（实测相机 [48.38,42.47,48.38]），进一步裁切；Scene3D.tsx:236 的 far=200 也限制超远景。
```

**影响**

内置 current-wire 预设打开即导线顶部被裁掉；新建/加载的 arc/doubleArc 轨道在相机自适应后几乎不在画面内；窄 dock/竖屏（实测 689×1153，aspect 0.598）水平 FOV 远小于垂直 FOV，宽场景更容易裁切；大场景还会被 maxDistance/far 二次裁切。

**修复方案**

抽出纯函数 computeCameraFit(entities, aspect, fov, padding)：按 collider 形状/参数和 transform.rotation 计算世界 AABB（sphere→r；cuboid→half*；cylinder→(r,hh,r)；convexProfile→顶点/轮廓 AABB；arc→innerR+thickness 的 XY 半径与 width/2 的 Z；doubleArc→innerR+channelGap+clearance+thickness 外半径），合并 Box3；用包围球半径 R 与双轴 FOV，hfov=2*atan(tan(vfov/2)*aspect)，dist=R/sin(min(vfov,hfov)/2)*padding。设置 ctrl.maxDistance=Math.max(80,dist*1.2) 后再 ctrl.update()，并让 camera.far 覆盖 dist+R。用 current-wire、arc、doubleArc、aspect 0.6/1.78 回归。

### U3. [MEDIUM] 渲染层缺少统一形状/材质/主题抽象：几何构造在 5 处重复、无 IBL、预览与落地材质不一致

- **类别**: maintainability
- **工作量**: L
- **状态**: UNVERIFIED
- **涉及文件**: `frontend/src/components/EntityRenderer.tsx`、`frontend/src/components/TrackBuilder.tsx`、`frontend/src/components/PlacementGhost.tsx`、`frontend/src/components/ObjectBuilder.tsx`、`frontend/src/components/ProfilePreview.tsx`、`frontend/src/ecs/faceGeometry.ts`、`frontend/src/ecs/pickFace.ts`、`frontend/src/ecs/placementCalc.ts`、`frontend/src/utils/sceneValidation.ts`、`frontend/src/components/PropertyPanel.tsx`、`frontend/src/components/Scene3D.tsx`、`frontend/src/index.css`、`frontend/src/ecs/components/Material.ts`、`frontend/src/ecs/Entity.ts`

**证据**

```text
（合并：形状/几何重复、IBL 缺失、材质默认值分散、主题硬编码四条）同一套 ConvexGeometry 顶点循环复制在 EntityRenderer.tsx:215-221、PlacementGhost.tsx:56-65、ObjectBuilder.tsx:85-94、TrackBuilder.tsx:183-191 与 317-326、ProfilePreview.tsx:28-34（ProfilePreview 已无引用，是死代码）；ExtrudeGeometry 的 arc/doubleArc 构造在 EntityRenderer.tsx:223-271 与 TrackBuilder.tsx:193-230、328-364 重复。形状分派散落在 faceGeometry.ts:30-195、pickFace.ts:63-117、placementCalc.ts:16-60、sceneValidation.ts:171 的 z.enum 以及 PropertyPanel.tsx:1215-1284；EntityRenderer 对未知形状静默回退成球或空 collider（244-245、182-183）。材质/主题：选中青 #29d3e8 在 EntityRenderer.tsx:365、ConveyorBeltVisual.tsx:56-57、FixedJointRenderer.tsx:92-95、SpliceRenderer.tsx:96、VectorRenderer.tsx:30 各写一遍；#8b7fd4/#4a5a6a/#f472b6 等强调色、#1a3a4a/#29d3e8/#050511 等网格/深空色也硬编码在 Scene3D 等文件；2D UI 的 index.css:70-76 已有 --holo token，3D 层不消费。预览与落地材质/光照不一致：实体额外加 emissive 0.35、ambient 0.25/directional 0.8/0.2；建造器预览没有 emissive、ambient 0.7/directional 1.2（ObjectBuilder.tsx:116+347-349、TrackBuilder.tsx:265+778-780、ProfilePreview.tsx:46+86-88）。doubleArc 两条环带各建一份完全相同的 meshStandardMaterial（EntityRenderer.tsx:316-331），5 个 chevron 各建一份、力场 shaft/head 各建一份、每个矢量箭头两组材质+几何。另全 src 没有 <Environment>、scene.environment 或 PMREM 环境贴图；载流导线默认 metalness:0.8（src/ecs/Entity.ts:206；presets/current-wire.json:39-40），而 PBR 中 metalness 高的材质漫反射只剩 (1-metalness)，间接镜面完全依赖 environment；场景只有 ambientLight 0.25（Scene3D.tsx:393）和两盏 directionalLight（396-414），导线的 emissive 也只有 0.35（EntityRenderer.tsx:347），因此接近黑色。
```

**影响**

新增一种 collider 形状需要同时改 10+ 个 switch/枚举/表单文件；漏改不报错，而是静默渲染成球或没有碰撞；几何构造复制 5 份已经产生 dispose 行为不一致。调主题需改 10+ 文件，Canvas 与 dock 面板出现两套色值来源；预览与落地亮度/自发光/色调不一致，用户无法信任预览；重复材质实例随实体/箭头数线性增长，增加 GPU 资源与 uniform 上传。载流导线等金属物体失去金属反射和全息质感，用户若调高 metalness，物体只会越来越黑。

**修复方案**

建立 src/rendering/shapeRegistry.ts，以 ColliderShape 为 key 的 ShapeSpec（visualGeometry、colliderSpecs、faces、pickFace、bounds、zod 字段），导出的 COLLIDER_SHAPES 同时供 sceneValidation 的 enum 使用；抽取 geometryBuilders.ts 提供带参数键缓存的 buildConvexGeometry/buildArcGeometry/buildDoubleArcGeometries（统一 dispose）。把 EntityRenderer 拆成 EntityRigidBody（RigidBody+collider+同步 effect）、EntityVisual（geometry+材质+选中）、useEntitySelection，并用 RigidBodyAPI/ThreeEvent 替换 any。新增 src/theme/sceneTheme.ts（HOLO/DEEP_SPACE/GRID_CELL/SELECTED_EMISSIVE/IDLE_EMISSIVE/JOINT_IDLE 等）与 createMaterialPreset/getSharedMaterial，按 (color,roughness,metalness,preset) 缓存材质；三个预览 Canvas 复用同一 preset 与光照基准。用 drei <Environment resolution={64} frames={1} background={false} environmentIntensity={0.25}> 配合 <Lightformer> 在本地生成 PMREM（无需外链 HDR），或 PMREMGenerator + RoomEnvironment 一次性生成；保持背景 #050511。把材质默认值收敛到 Material.ts 的 MATERIAL_PRESETS（default 0.6/0.1、wire 0.4/0.8 等）和覆盖全部 shape 的 DEFAULT_COLORS，PropertyPanel 增加 roughness/metalness 滑杆。

### U4. [MEDIUM] 3D 无障碍缺口：语义色对比度不足、电荷正负仅靠红蓝、约束点击目标仅 3-7px 且选中仅换色、无 reduced-motion 与 hover

- **类别**: accessibility
- **工作量**: M
- **状态**: UNVERIFIED
- **涉及文件**: `frontend/src/components/ForceFieldRenderer.tsx`、`frontend/src/components/ForceFieldLines.tsx`、`frontend/src/components/SpringRenderer.tsx`、`frontend/src/components/FixedJointRenderer.tsx`、`frontend/src/components/SpliceRenderer.tsx`、`frontend/src/components/Scene3D.tsx`、`frontend/src/components/TrackBuilder.tsx`、`frontend/src/components/ObjectBuilder.tsx`、`frontend/src/components/ProfilePreview.tsx`、`frontend/src/components/ConveyorBeltVisual.tsx`、`frontend/src/components/EntityRenderer.tsx`

**证据**

```text
（合并：对比度/颜色编码、约束点击目标、reduced-motion、hover 四条）ForceFieldRenderer.tsx:13-20 与 ForceFieldLines.tsx:17-24 定义同一组语义色：electricPositive #ff4444、electricNegative #4444ff；力线 opacity 0.6（ForceFieldLines.tsx:354/389）、箭头 0.7、球体中心 alpha 0.35 且 DoubleSide。对 #050511 背景按线性/透明度混合：#4444ff@0.6 约 1.9-2.44:1，#a855f7 约 2.5:1，#ff4444 约 2.6-2.7:1，仅 gravity #88aabb 约 3.5:1 达到 WCAG 非文本 3:1；SpringRenderer.tsx:166-170 未选中弹簧基色 #4a5a6a 约 2.86:1。generateElectricLines（ForceFieldLines.tsx:149-210）对正/负电荷生成几何完全相同的线段，正负只由红/蓝色相区分，没有 +/− 标记、图例或线型差异。约束点击目标极细：弹簧 tube 半径 0.03（SpringRenderer.tsx:141/164）、关节连线圆柱半径 0.04（FixedJointRenderer.tsx:90）、拼接标记宽 0.06（SpliceRenderer.tsx:94）；默认相机距目标约 18.8m（Scene3D.tsx:225-237，fov 45），视口高约 800px 时 1m≈51px，0.06m 直径约 3px，且没有 hit proxy；三者选中反馈只换颜色（SpringRenderer.tsx:166-170、FixedJointRenderer.tsx:91-97、SpliceRenderer.tsx:95-100），showLink=false 时连线/标记整个不渲染（FixedJointRenderer.tsx:186-188、SpliceRenderer.tsx:83），约束在 3D 视口失去点击入口。全 src 无 matchMedia('(prefers-reduced-motion: reduce)')：Stars speed 0.5 持续漂移（Scene3D.tsx:251），建造器预览每帧自转（TrackBuilder.tsx:240-242、ObjectBuilder.tsx:100-102、ProfilePreview.tsx:40-42），传送带 chevron 持续滚动（ConveyorBeltVisual.tsx:28-40）。EntityRenderer.tsx:274-280 只注册 onClick，:335-350 的 mesh 没有 onPointerOver/Out/Enter/Leave，也没有 cursor 样式；SpringRenderer.tsx:163、SpliceRenderer.tsx:89、FixedJointRenderer.tsx:89,187 同样只有 onClick，全 src 无 onPointerOver/Out/Enter/Leave；Playwright 实测实体 mesh 的 R3F handlers 仅为 ['onClick']，canvas cursor='auto'。
```

**影响**

低视力用户和色觉障碍用户难以判断电荷正负与未选中弹簧，负电荷力线在深空背景上几乎不可见；约束很难被鼠标/触控选中，色觉障碍用户无法判断是否选中，隐藏连线后只能去 EntityList 重新找到约束；前庭敏感用户无法关闭持续动画，不符合 ui-ux-pro-max 的“无障碍对比度 / 避免仅靠颜色传达状态 / 尊重 prefers-reduced-motion”基线；桌面上用户无法从视觉上判断 3D 物体/约束可点击，点选前没有预反馈。

**修复方案**

提高语义色亮度/不透明度使混合后 ≥3:1（如负电荷改用 #6d8dff、力线 opacity 提到 0.85）；为正/负电荷添加 +/− 文本 sprite、不同线型（实线/虚线）或径向箭头，并给力场加图例/悬浮提示；弹簧选中态除换色外增加描边/光晕。为每条约束增加不可见但参与 raycast 的 hit proxy（半径 0.15-0.2，transparent、colorWrite=false、depthWrite=false），showLink=false 时保留小型锚点标记；选中态统一使用 Outlines/加粗 tube/端点发光环等非颜色线索。新增 useReducedMotion()（matchMedia + change 监听）：reduce 时 Stars speed=0、关闭建造器预览自转、冻结传送带为静止方向指示。给实体/约束 mesh 加 onPointerOver/onPointerOut：cursor='pointer' 并在 over 时提升 emissiveIntensity，out/卸载时恢复；placement 模式下禁用 hover。

## 完整性批评者提出的补审缺口

### 视觉属性管线与场景序列化/导入回填（建材质默认值、trail/vector 可见性、material 缺失）

- **相关文件**: `frontend/src/utils/sceneSerializer.ts`、`frontend/src/utils/sceneValidation.ts`、`frontend/src/store/snapshotSlice.ts`、`frontend/src/components/EntityRenderer.tsx`、`frontend/src/components/SceneLoader.tsx`、`frontend/src/components/PropertyPanel.tsx`、`frontend/src/components/objectFactory.ts`、`frontend/src/ecs/components/Material.ts`、`frontend/src/ecs/Entity.ts`、`frontend/src/presets/current-wire.json`、`frontend/src/presets/spring-oscillator.json`、`frontend/src/utils/sceneSerializer.test.ts`
- **遗漏原因**: 视觉属性在创建、编辑、导出/快照、导入四段链路上没有单一来源，且持久化会丢状态。createEntity 系列的材质默认值分散在 ecs/components/Material.ts、Entity.ts 与 objectFactory.ts，建造器预览又固定 roughness=0.55/metalness=0.15（ObjectBuilder.tsx:116、TrackBuilder.tsx:265），与落地实体的 DEFAULT_MATERIAL 0.6/0.1（wire 为 0.4/0.8）不一致；PropertyPanel 只能改 color，不能改 roughness/metalness。更严重的是持久化：serializeScene 明确跳过 trail/vector（sceneSerializer.ts:62-65），导出再导入会丢失每个实体的“显示轨迹/显示矢量”开关；快照虽然保存全部组件（snapshotSlice.ts:68-79），但恢复走 deserializeScene → validateSceneJSON，两处 KNOWN_COMPONENT_TYPES（sceneValidation.ts:351、sceneSerializer.ts:38-40）都不含 trail/vector，恢复时被当未知组件删除并产生警告，createEntity 再补默认 true，最终快照恢复把用户关掉的轨迹/矢量重新打开。导入校验也没有真正使用组件 schema：SceneSchema 用 z.record(z.string(), z.any())（sceneValidation.ts:354-358），导出的 EntitySchema/ComponentSchema 只在测试里用；缺 material 或字段非法的 JSON 能通过。EntityRenderer 要求 transform/rigidBody/collider/material 齐全，否则整实体 return null（EntityRenderer.tsx:117-120）——缺 material 的导入实体在列表中可见，但 3D 中既无 mesh 也无 RigidBody/Collider，物理与视觉同时消失。sceneSerializer.test.ts:39-55 还把 trail/vector 被丢弃写成预期断言，现有测试无法暴露视觉状态往返问题。
- **补审要求**: 补审视觉属性全链路，不要重复主题色/材质缓存问题。检查点：(1) 构造 trail.visible=false、vector.showVelocity/showForces=false 的场景，分别走 exportSceneToFile→importSceneFromFile 和 saveSnapshot→loadSnapshot（App.tsx:228-241），断言开关是否保留、是否出现 unknown component 警告；(2) 明确导出最小集与快照完整恢复的语义差异，检查 trail/vector 是否应加入两处 KNOWN_COMPONENT_TYPES 与 createEntity 默认逻辑；(3) 构造缺 material、material 字段缺失/越界/NaN、缺 rigidBody/collider、未知 collider.shape 的 JSON，验证 validateSceneJSON 是否真正调用 ComponentSchema/EntitySchema、deserializeScene 是否回填默认 material、EntityRenderer 应否用 fallback 材质而不是整实体 return null；(4) 对比 objectFactory/Entity.ts/presets/PropertyPanel/建造器预览四处的 color/roughness/metalness 默认值与编辑入口，确认预设加载后材质是否被覆盖；(5) 补视觉开关往返、缺 material、非法材质的回归测试，输出文件行号、复现步骤和修复建议。

### 多 Canvas 渲染预算、移动端 DPR 与 WebGL 上下文/资源生命周期（预览画布、SketchBoard、力场材质、上下文丢失）

- **相关文件**: `frontend/src/components/ForceFieldRenderer.tsx`、`frontend/src/components/ObjectBuilder.tsx`、`frontend/src/components/TrackBuilder.tsx`、`frontend/src/components/SketchBoard.tsx`、`frontend/src/components/ProfilePreview.tsx`、`frontend/src/components/Scene3D.tsx`、`frontend/src/components/App.tsx`、`frontend/src/main.tsx`
- **遗漏原因**: 多 Canvas 与命令式 GPU 资源的生命周期没有被审计。ForceFieldRenderer 的 RadialSphere 在 useMemo 中 new ShaderMaterial/MeshBasicMaterial（ForceFieldRenderer.tsx:172-197），却没有 dispose effect（同文件 UniformFieldArrows 在 121-129 手动 dispose）；material 通过 prop 挂到 mesh，R3F 的 removeChild 只对 child.object 调 dispose，不会释放 material prop，因此删除力场、切换 kind/charge、拖动 range/position 都会留下未释放的材质/program，和已合并的 EntityRenderer primitive geometry 泄漏是不同的一类。ObjectBuilder.tsx:347-352 与 TrackBuilder.tsx:778-794 的预览 Canvas 未设置 dpr/frameloop，默认 [1,2]+always，useFrame 自转持续；Radix Dialog 打开时主 Scene3D Canvas 仍在背后 always 渲染（含 2048² 阴影与 Bloom），DialogContent 还叠了 backdrop-filter blur(10px)，形成两个同时运行的 WebGL 上下文和额外合成成本。已合并的 frameloop 发现只覆盖 dock 面板隐藏，没有覆盖 Modal 遮挡。SketchBoard 的画布固定 SIZE=360 再按 CSS 100% 拉伸（SketchBoard.tsx:10、59-62、176-181），在宽于 360px 的建造器中会变糊，也未按容器/DPR 重设 buffer。最后，App.checkWebGL 接受 webgl1（App.tsx:61-62），但 three 0.174 只创建 webgl2（WebGLRenderer 内 contextName='webgl2'），WebGL1-only 设备会通过预检后在 Canvas 构造时失败；main.tsx:6-9 没有应用级 ErrorBoundary，全项目也没有 webglcontextlost/restored 监听、降级或恢复 UI，上下文丢失后只能白屏/冻结。
- **补审要求**: 补审多 Canvas 与 GPU 上下文生命周期，不要重复 EntityRenderer 几何 dispose 与主 Canvas frameloop/MSAA 已有结论。检查点：(1) 枚举运行期 WebGL 上下文：Scene3D、ObjectBuilder、TrackBuilder（以及无引用的 ProfilePreview），在打开/关闭建造器、同时打开两个 Dialog、dock 面板切换时统计上下文数和 rAF 状态；(2) 检查预览 Canvas 的 dpr/frameloop/gl/antialias 与 62vh 尺寸，评估主画布 always + 预览 always + backdrop-filter 的合成/填充成本，给出统一 quality tier/dpr 或暂停策略；(3) 用 WEBGL_lose_context 强制丢失主/预览画布上下文，验证 webglcontextlost/restored 处理、ErrorBoundary、用户提示与恢复；核对 App.checkWebGL 的 webgl1 fallback 是否与 three 0.174 webgl2-only 矛盾；(4) 审查所有 new THREE.Material/Texture/RenderTarget 的 dispose：重点 RadialSphere 的 ShaderMaterial/glowMaterial 在删除力场、切换 kind/charge、拖动 range/position 时是否释放，给出 cleanup；(5) 检查 SketchBoard 固定 360 buffer 与 CSS 100% 的拉伸/DPR；(6) 补 Canvas 配置、上下文丢失和材质释放的测试。

### 3D 视口交互反馈、空白取消选中、触摸放置、相机取景与渲染测试缺口

- **相关文件**: `frontend/src/components/Scene3D.tsx`、`frontend/src/components/PlacementGhost.tsx`、`frontend/src/components/EntityRenderer.tsx`、`frontend/src/components/Scene3D.test.tsx`、`frontend/src/__tests__/runtime-prop-sync.test.tsx`
- **遗漏原因**: 3D 视口的选择/放置反馈和相机取景存在未被覆盖的行为问题。Scene3D.tsx:335-341 用一个 visible={false} 的 2000×2000 平面承接 onPointerMissed，但 three 0.174 的 Raycaster 不检查 object.visible（实测默认相机下该平面在距离约 800 处被命中），而 R3F 的 EVENT_REGEX 会把 onPointerMissed 注册进 internal.interaction；于是空白点击产生 hit，hits.length 不为 0，onPointerMissed 不触发，点击空白无法取消选中（默认视角几乎必然）。PlacementGhost 的 hitRef 初值是 [0,0,0]/[0,1,0]，只在 pointermove 更新（PlacementGhost.tsx:46、90-107），落位却发生在 pointerdown 且立即执行（119-128）；触摸/快速点击没有先行 pointermove，会把物体放到世界原点（或上一次命中点），虚影也停在原点，移动端放置基本不可用。全项目 3D 实体没有 onPointerOver/Out 或 cursor 反馈（仅 EntityRenderer 的 onClick），放置 ghost 始终青色，没有无效位置/实体上限失败提示。相机方面，CameraFitter（Scene3D.tsx:89-150）只用 transform.position 点集计算包围盒，忽略 collider 尺寸与视口 aspect，单点场景（expandByScalar(1) 只有 2m）和大轨道/current-wire 的 6m 半高导线加载后可能取景过近被裁切。测试层面 Scene3D.test.tsx:5-41 把 Canvas/three/drei/rapier/postprocessing 全部 mock，runtime-prop-sync.test.tsx:56-59 把 Outlines mock 成 null，没有 raycast/事件/几何/相机行为测试，以上问题均无法回归。
- **补审要求**: 补审 3D 视口交互、取景与测试，不要重复 Outlines 挂载和 PlacementGhost pointermove raycast 性能已有结论。检查点：(1) 在默认/侧后方相机用 three Raycaster + R3F 事件语义复现 Scene3D 隐形平面：确认空白点击是否命中、onPointerMissed 是否执行，给出 raycast={() => null} 或改为 Canvas onPointerMissed 的修复；(2) 用 Playwright 触摸仿真验证 PlacementGhost 在 pointerdown-first 序列下是否落到 (0,0,0)、虚影初始位置、实体上限/无效位置是否有视觉反馈；(3) 检查所有实体/约束的 hover 反馈、cursor、选中非颜色线索与 ghost 无效态；(4) 逐预设验证 CameraFitter：current-wire（导线 halfHeight=6）、单点/大型 arc/doubleArc、窄 dock 或竖屏 aspect 下是否裁切，包围盒是否应纳入 collider 尺寸；(5) 总结现有渲染测试的 mock 盲区，建议引入 @react-three/test-renderer 或最小 scene graph 断言，至少覆盖 raycast/空白取消/触摸放置/相机 framing；输出文件行号、复现步骤和修复建议。

---

_本报告由审计工作流自动生成；所有 CONFIRMED/PARTIAL 条目均经过独立验证代理回到源码逐行核实。_