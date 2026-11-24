// OpenYouTape adaptations: cancellation, progress and bounded scan phase.
import {abortable} from '../shared/abortable.js';
// 控制台：「我的电路」下拉的候选（D-704：能公开读到的做成下拉，读不全的「下拉 + 也能手填」）。2026-11-08 由编写窗口编写。
// 链上没有「按钱包列出电路」的查询（TapeKit 内核、TAPs 里都没有 tokenOfOwnerByIndex 之类），候选来自两处：
// - 这台电脑上用过的：核对通过的电路名记在本机（只记名字，最多 RECENT_MAX 个，新的在前）；
// - 链上找（findCircuits）：每条链的处理器合约（工厂的 cpuCount / cpuAt，最多 MAX_CPUS 个）在最近一段区块里「转给这个钱包」的 Transfer 事件
//   （eth_getLogs，按接收地址过滤；TapeKit 内核的读链节点，多家一致才算），从新往旧分段查、每条链最多 SEGMENTS 段、一段 SPAN 块，
//   哪段读不到（节点不给、超过范围）就停下那条链；找到的 tokenId 拼成电路名（circuitName），再读链核对现在的持有人还是这个钱包。
//   只看得到最近这些区块里收到的电路：更早的找不到，用「用过的」或手填。控制台只找钱包当前所在的那条链（钱包换了链再找那一条），
//   不把每条链都问一遍。
// 2026-11-14（审计 UX 第一节 3）：X Layer 的公共读链节点 eth_getLogs 一次最多 100 块，原来一段 10000 块永远读不到；X Layer 改成一段 100 块、
//   一次批量发 10 段（kernel 的 many 合成一包），段数照 SCAN_BY_CHAIN；别的链照旧。onScan({ chainId, blocks, seconds, complete })
//   报告这条链实际查了多少块、大约多久（读首尾两块的时间戳），控制台照它写明「只查了哪条链、最近大约多久」。
// 2026-11-15（审计第二轮 1）：X Layer 实测还是找不到：一包 10 段被限流、只读工厂前 32 台处理器（一键开通用的 TAPELIQUID 是第 265 台）。改成：
//   - 事件只按 topic 过滤（Transfer、收件人是这个钱包），不按处理器地址：钱包收到的转账一般不多，读链量和处理器多少无关；带 4 个 topic 的才是 ERC-721，
//     再问工厂 isCPU 认出是不是处理器，编号先用调用方给的已知编号（known，例如一键开通的处理器）核对 cpuAt，其余的用内核的 cpuIndexOf 或按序扫；
//   - 一包最多 3 段（dRPC 免费档一包 3 个）；没读成的那包等一会儿重试（最多 3 次，退避加倍），还不行就只问一家节点，单家读成的只作候选（unverified），
//     选中后由控制台照旧核对；每家都读不成才停下；
//   - onScan 另报 failed（一段都没读成：控制台写「这次没查成」，不写成没找到）。
// 选中以后由控制台照旧读链核对持有人、开通、付费（console.mjs 的 check）。不发交易；本机只记电路名。
import { encodeCall, decodeResult } from '@taperelay/client/vendor/tapekit-kernel/abi.js';
import { SEL } from '@taperelay/client/vendor/tapekit-kernel/selectors.js';
import { createRpc } from '@taperelay/client/vendor/tapekit-kernel/rpc.js';
import { circuitName, isAccount } from '@taperelay/client/src/circuit.mjs';

export const RECENT_KEY = 'taperelay.console.circuits';
export const RECENT_MAX = 20;
/** ERC-721 的 Transfer(address,address,uint256) 事件（topic0） */
export const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const SEGMENTS = 4, SPAN = 10000, MAX_FOUND = 20, BATCH = 3, RETRIES = 3, BACKOFF_MS = 800, CPU_SCAN = 30;
/** 各链读事件的分段：X Layer 的公共节点一次最多 100 块（审计 2026-11-14 UX 第一节 3），段数多一些；pause：两包之间歇一会儿，免得被限流 */
export const SCAN_BY_CHAIN = Object.freeze({ 196: Object.freeze({ span: 100, segments: 120, pause: 120 }) });
const ADDR = /^0x[0-9a-fA-F]{40}$/;

/** 这台电脑上用过的电路名（只认规范的名字；本机存储读不了就当没有） */
export function recentCircuits(storage = globalThis.localStorage) {
  try {
    const v = JSON.parse(storage?.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && isAccount(x)))].slice(0, RECENT_MAX) : [];
  } catch { return []; }
}
/** 记下一枚核对通过的电路（放到最前面）；记不下也不要紧 */
export function rememberCircuit(name, storage = globalThis.localStorage) {
  if (!isAccount(name)) return;
  try { storage?.setItem(RECENT_KEY, JSON.stringify([name, ...recentCircuits(storage).filter((x) => x !== name)].slice(0, RECENT_MAX))); } catch { /* 记不下照样能用 */ }
}

const word = (hexStr) => BigInt(`0x${String(hexStr).replace(/^0x/, '').slice(0, 64) || '0'}`);
const topicOf = (address) => `0x${address.toLowerCase().replace(/^0x/, '').padStart(64, '0')}`;
const hexBlock = (n) => `0x${n.toString(16)}`;

/**
 * 链上找这个钱包最近收到的电路。kernel：TapeKit 内核（kernel.rpc.forChain、kernel.networks、kernel.resolve；有 cpuIndexOf 就用它查处理器编号）；owner：钱包地址；
 * chainIds：只找这几条链（控制台给钱包当前所在的那条；不给就是内核认识的每一条）。
 * segments、span：不给时按 SCAN_BY_CHAIN（X Layer 一段 100 块），再没有就是 SEGMENTS 段、一段 SPAN 块。
 * known：{ 链号: [{ cpu（处理器合约地址）, index（它在工厂里的编号） }] }：常用的处理器（例如一键开通用的），先照它核对 cpuAt，省得按序扫工厂。
 * onScan({ chainId, blocks（实际查了几块）, seconds（这些块大约跨了多少秒，读不到是 null）, complete（查到了链的开头）, failed（一段都没读成）, partial（中途读不下去停了） })：
 * 每条链查完报一次。返回 [{ name, chainId, unverified? }]（unverified：只有一家节点给出、或读链核对没读成，只作候选；别的都是现在的持有人还是 owner 的）；
 * 新的在前、去重，最多 MAX_FOUND 个。读不到的链跳过，不抛错。
 */
export async function findCircuits(kernel, owner, { chainIds = null, segments = null, span = null, max = MAX_FOUND, known = {}, onScan = () => {}, signal, onProgress = () => {}, maxScanMs = 20000, sleepMs = (ms) => new Promise((ok) => setTimeout(ok, ms)) } = {}) {
  signal?.throwIfAborted();const wait=value=>abortable(value,signal);
  if (!ADDR.test(String(owner)) || !kernel?.rpc?.forChain) return [];
  const nets = (Array.isArray(kernel.networks) ? kernel.networks : []).filter((n) => !chainIds || chainIds.includes(n.chainId));
  const found = [];
  for (const net of nets) {
    if (found.length >= max) break;
    let rpc, pin, reported = false;
    const report = (x) => { if (reported) return; reported = true; try { onScan(x); } catch { if(signal?.aborted)throw signal.reason; /* 报告出错不影响找 */ } };
    try {
      rpc = kernel.rpc.forChain(net.chainId);
      pin = await wait(rpc.pinBlock());                                           // 几家节点都认的高度（往回 2 块），日志和调用都钉在它上面
    } catch { if(signal?.aborted)throw signal.reason; report({ chainId: net.chainId, blocks: 0, seconds: null, complete: false, failed: true }); continue; }
    try {
      const latest = Number(word(pin));
      const plan = SCAN_BY_CHAIN[net.chainId] ?? {};
      const width = span ?? plan.span ?? SPAN, count = segments ?? plan.segments ?? SEGMENTS;
      // 只问一家节点（按法定人数读不成时的退路）：每个运营方挑一个地址，各建一个 quorum 为 1 的读链
      const singles = [];
      try {
        const seen = new Set();
        for (const u of rpc.urls ?? []) { const op = rpc.operatorOf?.(u) ?? u; if (seen.has(op)) continue; seen.add(op); singles.push(createRpc({ urls: [u], quorum: 1, maxBatch: BATCH })); }
      } catch { if(signal?.aborted)throw signal.reason; singles.length = 0; }
      /** 一包请求：先按法定人数读（限流时退避重试），读不成再逐家只问一家；返回 { rs, single } 或 null */
      const read = async (reqs) => {
        signal?.throwIfAborted();
        for (let a = 0; a < RETRIES; a++) {
          try { const rs = await wait(rpc.many(reqs)); if (rs.every((r) => r?.ok)) return { rs, single: false }; } catch { if(signal?.aborted)throw signal.reason; /* 限流、节点不够 */ }
          if (a < RETRIES - 1) await wait(sleepMs(BACKOFF_MS * 2 ** a));
        }
        for (const one of singles) {
          try { const rs = await wait(one.many(reqs)); if (rs.every((r) => r?.ok)) return { rs, single: true }; } catch { if(signal?.aborted)throw signal.reason; /* 换下一家 */ }
        }
        return null;
      };
      // 从新往旧排好每一段，每 BATCH 段合成一包发
      const ranges = [];
      for (let k = 0, to = latest; k < count && to >= 0; k++, to -= width) { const from = Math.max(0, to - width + 1); ranges.push([from, to]); if (from === 0) break; }
      let oldest = null, stopped = false;
      const scanStarted=Date.now();
      const hits = [];                                                      // { address, id, single }，从新往旧
      for (let i = 0; i < ranges.length; i += BATCH) {
        signal?.throwIfAborted();
        if(i&&Date.now()-scanStarted>=maxScanMs){stopped=true;break;}
        onProgress({chainId:net.chainId,blocks:oldest===null?0:latest-oldest+1});
        if (i && plan.pause) await wait(sleepMs(plan.pause));
        const part = ranges.slice(i, i + BATCH);
        // 不用 getLogs：它把「出错」和「没有」都给成空的。只按 topic 过滤：Transfer、收件人是这个钱包（不按处理器地址，工厂里有几百台）
        const got = await read(part.map(([from, to]) => ({ method: 'eth_getLogs', params: [{ topics: [TRANSFER_TOPIC, null, topicOf(owner)], fromBlock: hexBlock(from), toBlock: hexBlock(to) }] })));
        if (!got) { stopped = true; break; }
        for (const [j, [from]] of part.entries()) {
          const logs = got.rs[j]?.logs;
          if (!Array.isArray(logs)) { stopped = true; break; }
          oldest = from;
          for (const l of logs.slice().reverse()) {
            if (l.topics?.length !== 4) continue;                           // ERC-721 的 Transfer 带三个索引参数（ERC-20 的只有两个）
            hits.push({ address: String(l.address).toLowerCase(), id: word(l.topics[3]), single: got.single });
          }
        }
        if (stopped) break;
      }
      if (oldest === null) { report({ chainId: net.chainId, blocks: 0, seconds: null, complete: false, failed: true }); continue; }
      let seconds = null;
      try {
        const ts = (b) => ({ method: 'eth_getBlockByNumber', params: [hexBlock(b), false], normalize: (x) => ({ timestamp: x?.timestamp ?? null }) });
        const got = await read([ts(oldest), ts(latest)]);
        const [a, b] = got?.rs ?? [];
        const t0 = Number(word(a?.raw?.timestamp ?? '0x0')), t1 = Number(word(b?.raw?.timestamp ?? '0x0'));
        if (a?.ok && b?.ok && t1 >= t0 && t0 > 0) seconds = t1 - t0;
      } catch { if(signal?.aborted)throw signal.reason; seconds = null; }
      report({ chainId: net.chainId, blocks: latest - oldest + 1, seconds, complete: oldest === 0, failed: false, partial: stopped });
      if (!hits.length) continue;
      // 哪些合约是处理器、编号多少：工厂的 isCPU 一次问完；编号先照 known 核对 cpuAt，再用内核的 cpuIndexOf，没有就按序扫
      const addrs = [...new Set(hits.map((h) => h.address))].filter((x) => ADDR.test(x));
      const cpuOf = new Map();
      const isCpu = await read(addrs.map((x) => ({ method: 'eth_call', params: [{ to: net.factory, data: encodeCall(SEL.isCPU, ['address'], [x]) }, pin] })));
      const cpus = addrs.filter((x, k) => { try { return isCpu && decodeResult(['bool'], isCpu.rs[k].value)[0] === true; } catch { if(signal?.aborted)throw signal.reason; return false; } });
      const knownHere = (known?.[net.chainId] ?? []).filter((k) => cpus.includes(String(k.cpu).toLowerCase()) && Number.isSafeInteger(Number(k.index)));
      if (knownHere.length) {
        const at = await read(knownHere.map((k) => ({ method: 'eth_call', params: [{ to: net.factory, data: encodeCall(SEL.cpuAt, ['uint256'], [BigInt(k.index)]) }, pin] })));
        knownHere.forEach((k, i) => { try { if (at && String(decodeResult(['address'], at.rs[i].value)[0]).toLowerCase() === String(k.cpu).toLowerCase()) cpuOf.set(String(k.cpu).toLowerCase(), Number(k.index)); } catch { if(signal?.aborted)throw signal.reason; /* 对不上：下面再查 */ } });
      }
      let table = null;                                                     // 按序扫工厂得到的 { 地址: 编号 }（只在真要用时扫一次）
      for (const c of cpus) {
        if (cpuOf.has(c)) continue;
        if (typeof kernel.cpuIndexOf === 'function') {
          try { const i = await wait(kernel.cpuIndexOf(c, pin, { chainId: net.chainId })); if (i !== null && i !== undefined) { cpuOf.set(c, Number(i)); continue; } } catch { if(signal?.aborted)throw signal.reason; /* 下面按序扫 */ }
        }
        if (!table) {
          table = new Map();
          try {
            const cnt = await read([{ method: 'eth_call', params: [{ to: net.factory, data: encodeCall(SEL.cpuCount) }, pin] }]);
            const n = cnt ? Number(decodeResult(['uint'], cnt.rs[0].value)[0]) : 0;
            for (let s = n - 1; s >= 0 && cpus.some((x) => !cpuOf.has(x) && !table.has(x)); s -= CPU_SCAN) {     // 新的处理器在后面：从后往前扫
              const idx = Array.from({ length: Math.min(CPU_SCAN, s + 1) }, (_, k) => s - k);
              const rs = await read(idx.map((i) => ({ method: 'eth_call', params: [{ to: net.factory, data: encodeCall(SEL.cpuAt, ['uint256'], [BigInt(i)]) }, pin] })));
              if (!rs) break;
              idx.forEach((i, k) => { try { table.set(String(decodeResult(['address'], rs.rs[k].value)[0]).toLowerCase(), i); } catch { if(signal?.aborted)throw signal.reason; /* 跳过 */ } });
            }
          } catch { if(signal?.aborted)throw signal.reason; /* 扫不成：这几台的电路找不到 */ }
        }
        if (table.has(c)) cpuOf.set(c, table.get(c));
      }
      for (const h of hits) {
        if (found.length >= max) break;
        if (!cpuOf.has(h.address)) continue;
        let name;
        try { name = circuitName({ chainId: net.chainId, processor: cpuOf.get(h.address), id: h.id }); } catch { if(signal?.aborted)throw signal.reason; continue; }
        if (found.some((f) => f.name === name)) continue;
        try {
          const res = await wait(kernel.resolve(name, { chainId: net.chainId }));
          if (res?.holder && String(res.holder).toLowerCase() === String(owner).toLowerCase()) found.push({ name, chainId: net.chainId, ...(h.single ? { unverified: true } : {}) });
        } catch { if(signal?.aborted)throw signal.reason; found.push({ name, chainId: net.chainId, unverified: true }); }   // 读链核对没读成：只作候选，选中后照旧核对
      }
    } catch { if(signal?.aborted)throw signal.reason; report({ chainId: net.chainId, blocks: 0, seconds: null, complete: false, failed: true }); }
  }
  return found;
}
