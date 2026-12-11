// 용어 옆 그림 구성(docs/05 "그림 공통 도형"): 그림 하나 = 장면 하나. 도형은 shapes.ts의 것만 쓴다(같은 것은 같은 모양).
// build-figures.ts가 이 목록으로 content/figures/<id>.svg를 만든다. deadlock-intersection.svg는 손으로 그린 채로 둔다(이 목록에 없음)
// 읽는 법: 그림만 봐도 이해되도록 사물에는 이름을, 화살표에는 한마디 설명을 그림 안에 직접 쓴다(낱말·구, 20자 이하). 번호는 순서.
// 색: 중립 = 정상 흐름, 강조(공격색 하나) = 문제·공격·불가능(X), 방어색 = 막는 쪽(SSL의 HTTPS). 한 그림에 3가지를 넘기지 않는다
import {
  along,
  alongQ,
  arrow,
  arrowQ,
  cell,
  cookie,
  disk,
  lock,
  packet,
  page,
  path,
  pc,
  person,
  plate,
  polygon,
  proc,
  ram,
  rect,
  router,
  server,
  tag,
  text,
  xmark,
} from "./shapes.ts";

export type FigureDesign = { id: string; parts: string[] };

const at = (p: [number, number]) => p;
/** 그림 맨 아래 한 줄: 이 그림의 결론 */
const headline = (s: string) => text(120, 226, s);

/** TCP 3-way 핸드셰이크: 클라이언트 A와 서버 B가 신호 세 번을 위에서 아래로. 정상 흐름이라 모두 중립색 */
const tcpHandshake = (): string[] => [
  path("M52 90V232M188 90V232", "k-soft"),
  ...pc(52, 36, "A"),
  ...server(188, 36, "B"),
  ...arrow(56, 106, 184, 130),
  ...tag(120, 118, 1),
  ...arrow(184, 148, 56, 172),
  ...tag(120, 160, 2),
  ...arrow(56, 190, 184, 214),
  ...tag(120, 202, 3),
];

/** 콜 스택: 함수가 다른 함수를 부를 때마다 접시(호출 한 번)가 쌓이고, 맨 위만 실행 중이며, 끝나면 맨 위부터 빠진다 */
const callStackPlates = (): string[] => [
  path("M8 202H132", "k-ink"),
  ...plate(14, 20, { ghost: true }),
  text(70, 36, "다음 호출"),
  ...plate(14, 58, { label: "C() 실행 중" }),
  ...plate(14, 96, { label: "B()" }),
  ...plate(14, 134, { label: "A()" }),
  ...plate(14, 164, { label: "main()" }),
  ...arrow(164, 190, 164, 60),
  ...tag(164, 126, 1),
  text(180, 46, "호출하면 쌓임"),
  ...arrow(212, 60, 212, 190),
  ...tag(212, 126, 2),
  text(196, 206, "끝나면 빠짐"),
  headline("맨 위 한 장만 실행된다"),
];

/** 스택 오버플로: 같은 함수가 끝없이 자신을 불러 접시가 한도(점선)까지 차고, 한 장 더 쌓으려는 순간 프로그램이 멈춘다 */
const stackOverflowLimit = (): string[] => [
  path("M8 202H132", "k-ink"),
  ...plate(14, 164, { label: "f()" }),
  ...plate(14, 126, { label: "f()" }),
  ...plate(14, 88, { label: "f()" }),
  ...plate(14, 50, { label: "f()" }),
  path("M8 40H232", "k-accd"),
  text(190, 54, "스택 한도"),
  ...plate(14, 4, { tone: "acc", label: "f()" }),
  xmark(168, 20, 9),
  text(204, 20, "넘침"),
  text(190, 100, "자기 자신을"),
  text(190, 116, "계속 호출"),
  ...arrow(190, 190, 190, 134),
  headline("한도를 넘으면 프로그램이 멈춘다"),
];

/** ARP 스푸핑: 같은 망의 공격자가 "내가 공유기"라고 속여, PC의 패킷이 공유기로 곧장 가지 않고 공격자를 거쳐 간다 */
const arpDetour = (): string[] => {
  const a1 = { from: [56, 134], to: [100, 98] } as const;
  const a2 = { from: [140, 98], to: [184, 134] } as const;
  return [
    path("M74 160H166", "k-soft"),
    xmark(120, 160, 9),
    text(120, 182, "원래 가던 길"),
    ...pc(44, 158, "내 PC"),
    ...router(196, 158, "공유기"),
    text(120, 8, "“내가 공유기야”"),
    ...person(120, 46, "attacker", "공격자"),
    ...arrow(...a1.from, ...a1.to, "acc"),
    ...tag(...at(along(...a1.from, ...a1.to, 0.5)), 1),
    ...arrow(...a2.from, ...a2.to, "acc"),
    ...tag(...at(along(...a2.from, ...a2.to, 0.5)), 2),
    headline("패킷이 공격자를 거쳐 간다"),
  ];
};

/** SSL 스트리핑: 사용자와 공격자 사이는 암호화가 없고(열린 자물쇠, 붉은 점선), 공격자와 서버 사이는 HTTPS(닫힌 자물쇠, 파란 실선) */
const sslStrippingPath = (): string[] => {
  const l1 = { from: [50, 142], to: [104, 92] } as const;
  const l2 = { from: [136, 92], to: [190, 142] } as const;
  return [
    ...arrow(...l1.from, ...l1.to, "acc", true),
    ...arrow(...l2.from, ...l2.to, "def"),
    ...lock(...at(along(...l1.from, ...l1.to, 0.5)), true),
    ...lock(...at(along(...l2.from, ...l2.to, 0.5)), false),
    ...person(34, 164, "user", "사용자"),
    ...person(120, 34, "attacker", "공격자"),
    ...server(206, 164, "서버"),
    text(40, 82, "HTTP 평문"),
    text(194, 82, "HTTPS 암호문"),
    ...tag(...at(along(...l1.from, ...l1.to, 0.12)), 1),
    ...tag(...at(along(...l2.from, ...l2.to, 0.8)), 2),
    headline("공격자는 사용자 쪽 내용을 읽는다"),
  ];
};

/** 클릭재킹: 눈에 보이는 건 미끼 화면의 버튼이지만, 그 위에 투명하게 겹쳐 놓은 은행 화면의 버튼이 클릭을 받는다 */
const clickjackingLayers = (): string[] => [
  rect(14, 70, 170, 118, 8, "k-box"),
  text(76, 86, "미끼 페이지"),
  rect(24, 136, 110, 34, 8, "k-box"),
  text(60, 153, "경품 받기"),
  rect(6, 54, 228, 142, 8, "k-soft"),
  text(170, 42, "투명한 은행 화면"),
  rect(96, 130, 100, 34, 8, "k-accd"),
  text(166, 147, "송금"),
  text(120, 8, "사용자는 여기를 클릭"),
  ...arrow(116, 22, 116, 126, "acc"),
  headline("보이는 버튼 대신 송금이 눌린다"),
];

/** 경쟁 상태: 두 스레드가 같은 값 100을 읽고(1, 2) 각자 +50을 해 150을 써서(3, 4) 한쪽의 변경이 사라진다 */
const raceConditionLostUpdate = (): string[] => {
  const r1 = [100, 58, 52, 64, 46, 98] as const;
  const r2 = [140, 58, 188, 64, 194, 98] as const;
  const w1 = [46, 144, 52, 190, 88, 192] as const;
  const w2 = [194, 144, 188, 190, 152, 192] as const;
  return [
    ...cell(120, 38, "잔액 100", "ink", 88, 36),
    ...cell(120, 192, "잔액 150", "acc", 88, 36),
    ...proc(40, 120, "A"),
    ...proc(200, 120, "B"),
    text(120, 120, "A·B = 스레드"),
    ...arrowQ(...r1),
    ...arrowQ(...r2),
    ...arrowQ(...w1, "acc"),
    ...arrowQ(...w2, "acc"),
    ...tag(...at(alongQ(...r1, 0.4)), 1),
    ...tag(...at(alongQ(...r2, 0.4)), 2),
    ...tag(...at(alongQ(...w1, 0.55)), 3),
    ...tag(...at(alongQ(...w2, 0.55)), 4),
    headline("둘 다 +50 해서 150이 됨"),
  ];
};

/** SYN 플러딩: 공격자가 SYN만 쏟아 서버의 대기열(반쯤 열린 연결을 적어 두는 칸)이 가득 차, 정상 사용자는 들어갈 칸이 없다 */
const synFloodQueue = (): string[] => {
  const atk = { from: [68, 54], to: [126, 92] } as const;
  const ok = { from: [68, 150], to: [126, 134] } as const;
  const slots = [0, 1].flatMap((j) => [0, 1, 2].map((i) => rect(150 + i * 26, 96 + j * 28, 22, 22, 4, "k-accf")));
  return [
    ...person(38, 44, "attacker", "공격자"),
    ...pc(38, 150, "사용자"),
    rect(132, 72, 100, 100, 8, "k-box"),
    text(182, 60, "서버의 대기열"),
    ...slots,
    text(182, 156, "가득 참"),
    ...arrow(...atk.from, ...atk.to, "acc"),
    ...[0.35, 0.6, 0.85].flatMap((t) => packet(...at(along(...atk.from, ...atk.to, t)))),
    text(112, 30, "SYN만 계속"),
    ...tag(70, 54, 1),
    ...arrow(...ok.from, ...ok.to),
    xmark(106, 142, 8),
    text(96, 176, "자리 없음"),
    ...tag(80, 148, 2),
    headline("정상 요청이 거절된다"),
  ];
};

/** 세션 하이재킹: 사용자의 로그인 쿠키가 서버로 가는 길에서 공격자가 몰래 복사해(2), 그 쿠키를 서버에 내밀면(3) 본인으로 믿는다 */
const sessionHijackingCookie = (): string[] => {
  const main = { from: [66, 160], to: [176, 160] } as const;
  const steal = { from: [100, 154], to: [100, 100] } as const;
  const use = { from: [124, 76], to: [190, 126] } as const;
  return [
    ...person(36, 150, "user", "사용자"),
    ...server(204, 150, "서버"),
    ...person(100, 46, "attacker", "공격자"),
    ...arrow(...main.from, ...main.to),
    ...cookie(...at(along(...main.from, ...main.to, 0.62))),
    text(120, 190, "로그인 쿠키"),
    ...tag(...at(along(...main.from, ...main.to, 0.12)), 1),
    ...arrow(...steal.from, ...steal.to, "acc", true),
    text(56, 108, "몰래 복사"),
    ...tag(122, 126, 2),
    ...arrow(...use.from, ...use.to, "acc"),
    ...cookie(...at(along(...use.from, ...use.to, 0.5)), "acc"),
    text(182, 62, "훔친 쿠키 사용"),
    ...tag(...at(along(...use.from, ...use.to, 0.2)), 3),
    headline("서버는 공격자를 본인으로 믿는다"),
  ];
};

/** 페이지 폴트: 프로그램이 메모리에 없는 페이지를 찾다 실패하고(1), 운영체제가 디스크에서 그 페이지를 읽어 메모리 빈 칸에 올린 뒤(2) 프로그램이 이어서 실행된다(3) */
const pageFaultPath = (): string[] => [
  rect(8, 22, 56, 36, 8, "k-box"),
  polygon([[28, 31], [28, 49], [44, 40]], "k-fill"),
  text(36, 72, "프로그램"),
  ...ram(176, 46, [true, true, true, false]),
  text(176, 84, "메모리"),
  text(84, 10, "이 페이지 줘"),
  ...arrow(68, 40, 102, 40),
  xmark(114, 40, 7),
  ...tag(80, 60, 1),
  text(108, 78, "없음!"),
  ...disk(176, 168),
  text(176, 206, "디스크"),
  ...arrow(209, 142, 209, 78),
  ...page(209, 112, "acc"),
  text(148, 112, "읽어 옴"),
  ...tag(184, 112, 2),
  ...arrowQ(132, 78, 96, 118, 44, 88),
  ...tag(...at(alongQ(132, 78, 96, 118, 44, 88, 0.5)), 3),
  text(84, 132, "이어서 실행"),
];

/** 컨텍스트 스위칭: CPU 하나를 A와 B가 번갈아 쓴다. 바꿀 때 멈추는 쪽의 상태를 저장하고(1), 이어받는 쪽의 저장된 상태를 불러온다(2) */
const contextSwitchStates = (): string[] => [
  text(120, 10, "CPU 하나, 시간 순서"),
  rect(8, 28, 80, 40, 8, "k-box"),
  polygon([[18, 41], [18, 55], [30, 48]], "k-fill"),
  text(58, 48, "A 실행"),
  rect(96, 32, 48, 32, 6, "k-soft"),
  text(120, 48, "전환"),
  rect(152, 28, 80, 40, 8, "k-box"),
  polygon([[162, 41], [162, 55], [174, 48]], "k-fill"),
  text(202, 48, "B 실행"),
  ...arrow(108, 74, 62, 126),
  ...tag(98, 88, 1),
  text(46, 94, "A 상태 저장"),
  ...arrow(178, 126, 132, 74),
  ...tag(150, 90, 2),
  text(198, 94, "B 상태 복원"),
  rect(14, 130, 76, 46, 8, "k-box"),
  text(52, 143, "A의 저장 칸"),
  ...[0, 1, 2].map((i) => rect(28 + i * 20, 156, 16, 12, 3, "k-soft")),
  rect(150, 130, 76, 46, 8, "k-box"),
  text(188, 143, "B의 저장 칸"),
  ...[0, 1, 2].map((i) => rect(164 + i * 20, 156, 16, 12, 3, "k-soft")),
  headline("전환할 때마다 상태를 옮긴다"),
];

/** IDOR: 로그인한 사용자가 주소의 번호만 101에서 102로 바꿔 보내면(1, 2), 서버가 주인을 확인하지 않고 남의 주문을 돌려준다(3) */
const idorIdSwap = (): string[] => [
  rect(14, 10, 212, 30, 8, "k-box"),
  text(120, 25, "/orders/101 (내 주문)"),
  ...arrow(120, 44, 120, 66),
  ...tag(88, 55, 1),
  text(172, 55, "번호만 바꿈"),
  rect(14, 70, 212, 30, 8, "k-boxa"),
  text(120, 85, "/orders/102 (남의 주문)"),
  ...arrow(120, 104, 120, 128, "acc"),
  ...tag(88, 116, 2),
  text(166, 116, "요청"),
  rect(14, 132, 212, 36, 8, "k-box"),
  text(120, 144, "서버"),
  text(120, 158, "주인 확인은 안 함"),
  ...arrow(120, 172, 120, 192, "acc"),
  ...tag(88, 182, 3),
  rect(14, 196, 212, 30, 8, "k-boxa"),
  text(120, 211, "남의 주문 내용이 보임"),
];

/** DNS 질의 과정: 리졸버가 사용자 대신 루트(1)·.com(2)·권한 네임서버(3)에 차례로 묻고, 마지막 서버가 IP 주소를 알려 준다. 정상 흐름이라 모두 중립색 */
const dnsResolutionChain = (): string[] => {
  const root = { from: [116, 100], to: [176, 46] } as const;
  const tld = { from: [116, 106], to: [176, 106] } as const;
  const auth = { from: [116, 112], to: [176, 166] } as const;
  return [
    ...pc(24, 100),
    text(24, 138, "내 PC"),
    ...arrow(48, 106, 58, 106),
    rect(60, 89, 56, 34, 8, "k-box"),
    text(88, 106, "리졸버"),
    ...arrow(...root.from, ...root.to),
    ...tag(...at(along(...root.from, ...root.to, 0.5)), 1),
    ...arrow(...tld.from, ...tld.to),
    ...tag(...at(along(...tld.from, ...tld.to, 0.5)), 2),
    ...arrow(...auth.from, ...auth.to),
    ...tag(...at(along(...auth.from, ...auth.to, 0.5)), 3),
    ...server(206, 46),
    text(206, 16, "루트"),
    ...server(206, 106),
    text(206, 76, ".com"),
    ...server(206, 166),
    text(206, 136, "권한 서버"),
    text(200, 198, "IP를 답함"),
    text(96, 8, "다음에 물을 곳을 알려 줌"),
    headline("리졸버가 대신 차례로 묻는다"),
  ];
};

/** DNS 증폭: 공격자가 출발지를 피해자 주소로 속인 작은 질문을 리졸버에 보내고(1), 리졸버가 큰 응답을 그 주소(피해자)로 보낸다(2) */
const dnsAmplificationReflect = (): string[] => {
  const q = { from: [60, 58], to: [92, 92] } as const;
  const r = { from: [130, 132], to: [182, 166] } as const;
  return [
    ...person(34, 32, "attacker", "공격자"),
    text(44, 112, "작은 질문"),
    text(44, 128, "출발지=피해자"),
    rect(92, 94, 56, 34, 8, "k-box"),
    text(120, 111, "리졸버"),
    ...server(206, 170, "피해자"),
    ...arrow(...q.from, ...q.to, "acc"),
    ...packet(...at(along(...q.from, ...q.to, 0.62))),
    ...tag(...at(along(...q.from, ...q.to, 0.2)), 1),
    ...arrow(...r.from, ...r.to, "acc"),
    ...[0.52, 0.68, 0.84].flatMap((t) => packet(...at(along(...r.from, ...r.to, t)))),
    ...tag(...at(along(...r.from, ...r.to, 0.2)), 2),
    text(96, 178, "훨씬 큰 응답"),
    headline("작은 질문이 큰 응답이 되어 쏟아진다"),
  ];
};

/** 포트 스캔: 스캐너가 포트마다 SYN을 보내 오는 응답으로 열림(SYN-ACK)·닫힘(RST)·필터링(무응답)을 구별한다 */
const portScanProbes = (): string[] => [
  ...person(32, 104, "attacker", "스캐너"),
  rect(160, 24, 76, 160, 8, "k-box"),
  text(198, 12, "서버의 포트"),
  rect(166, 36, 64, 36, 6, "k-box"),
  text(198, 54, "80 웹"),
  rect(166, 86, 64, 36, 6, "k-soft"),
  text(198, 104, "8080"),
  rect(166, 136, 64, 36, 6, "k-soft"),
  text(198, 154, "22 SSH"),
  ...arrow(66, 54, 158, 54),
  text(100, 40, "열림 (SYN-ACK)"),
  ...arrow(66, 104, 158, 104, "ink", true),
  text(100, 90, "닫힘 (RST)"),
  ...arrow(66, 154, 158, 154, "ink", true),
  text(100, 140, "무응답=필터링"),
  text(100, 196, "포트마다 SYN을 보냄"),
  headline("응답으로 열린 포트를 알아낸다"),
];

/** 경로 순회: 파일 이름에 ../ 를 넣어 공개 폴더(점선 안)에서 위로 빠져나가 폴더 밖의 시스템 파일에 닿는다 */
const pathTraversalEscape = (): string[] => [
  text(120, 12, "../../etc/passwd 요청"),
  ...arrow(120, 24, 120, 66),
  ...tag(90, 45, 1),
  rect(14, 70, 212, 92, 8, "k-soft"),
  text(120, 82, "공개 폴더 /var/www/files"),
  rect(26, 96, 76, 34, 8, "k-box"),
  text(64, 113, "report.pdf"),
  text(140, 146, "../ 로 빠져나감"),
  ...arrow(208, 100, 208, 172, "acc"),
  ...tag(208, 126, 2),
  rect(14, 176, 212, 36, 8, "k-boxa"),
  text(120, 194, "/etc/passwd 시스템 파일"),
  headline("폴더 밖의 파일까지 읽힌다"),
];

/** JWT 위조: 서버가 서명을 확인하면 고친 토큰은 거절되고(방어), 확인하지 않으면 role=admin이 그대로 통과한다 */
const jwtForgerySignature = (): string[] => [
  rect(14, 8, 212, 70, 8, "k-box"),
  text(120, 22, "JWT = 헤더.본문.서명"),
  rect(24, 36, 52, 32, 6, "k-box"),
  text(50, 52, "헤더"),
  rect(82, 36, 76, 32, 6, "k-boxa"),
  text(120, 52, "role=admin"),
  rect(164, 36, 52, 32, 6, "k-soft"),
  text(190, 52, "서명"),
  ...arrow(120, 82, 120, 106, "acc"),
  ...tag(92, 94, 1),
  text(176, 94, "고쳐서 보냄"),
  rect(14, 110, 212, 40, 8, "k-box"),
  text(120, 124, "서버: 서명 검사"),
  text(120, 140, "서명이 맞는가?"),
  ...arrow(62, 154, 62, 178, "def"),
  ...tag(36, 166, 2),
  text(62, 192, "맞지 않음 → 거절"),
  ...arrow(178, 154, 178, 178, "acc"),
  ...tag(152, 166, 3),
  text(178, 192, "검사 안 함 → 통과"),
  headline("서명을 확인해야 위조가 막힌다"),
];


/** 비밀번호 저장: 솔트가 없으면 같은 비밀번호가 같은 해시(한 번에 풀림), 솔트가 있으면 사용자마다 해시가 다르다 */
const passwordHashingSalt = (): string[] => [
  rect(10, 6, 220, 92, 10, "k-soft"),
  text(120, 20, "솔트 없음: 해시가 같다"),
  ...cell(62, 54, "kim: 해시 A", "acc", 96, 34),
  ...cell(178, 54, "lee: 해시 A", "acc", 96, 34),
  text(120, 84, "하나 풀면 둘 다 풀림"),
  rect(10, 108, 220, 92, 10, "k-soft"),
  text(120, 122, "솔트 있음: 해시가 다르다"),
  ...cell(62, 156, "s1+해시 B", "ink", 96, 34),
  ...cell(178, 156, "s2+해시 C", "ink", 96, 34),
  text(120, 186, "사용자마다 따로 대입"),
  headline("솔트가 있어야 한 번에 안 풀린다"),
];

/** 버퍼 오버플로: 긴 입력(1)이 버퍼를 넘쳐 옆의 값과 반환 주소를 덮어쓴다(2) */
const bufferOverflowFrame = (): string[] => [
  ...cell(40, 56, "긴 입력", "acc", 64, 34),
  ...arrow(74, 56, 102, 56, "acc"),
  ...tag(88, 38, 1),
  rect(106, 32, 122, 40, 8, "k-box"),
  text(167, 52, "버퍼 8칸"),
  rect(106, 82, 122, 40, 8, "k-boxa"),
  text(167, 102, "옆의 값 (덮어씀)"),
  rect(106, 132, 122, 40, 8, "k-boxa"),
  text(167, 152, "반환 주소 (덮어씀)"),
  ...arrow(92, 84, 92, 152, "acc"),
  ...tag(70, 118, 2),
  text(120, 192, "함수가 끝나면 이 주소로 이동"),
  headline("옆 칸과 돌아갈 주소를 덮어쓴다"),
];

/** Use-After-Free: 객체 사용(1) → 해제되고 p만 남음(2) → 같은 칸에 새 객체가 들어와 p가 남의 데이터를 가리킴(3) */
const useAfterFreeDangling = (): string[] => [
  ...cell(42, 36, "p", "ink", 44, 30),
  ...arrow(66, 36, 102, 36),
  ...tag(84, 18, 1),
  rect(106, 18, 122, 36, 8, "k-box"),
  text(167, 36, "객체 사용 중"),
  ...cell(42, 94, "p", "ink", 44, 30),
  ...arrow(66, 94, 102, 94, "ink", true),
  ...tag(84, 76, 2),
  rect(106, 76, 122, 36, 8, "k-soft"),
  text(167, 94, "해제됨 (빈 칸)"),
  text(120, 126, "p는 옛 주소를 그대로 가짐"),
  ...cell(42, 172, "p", "ink", 44, 30),
  ...arrow(66, 172, 102, 172, "acc"),
  ...tag(84, 154, 3),
  rect(106, 154, 122, 36, 8, "k-boxa"),
  text(167, 172, "새 객체 들어옴"),
  text(120, 202, "p는 남의 데이터를 가리킴"),
  headline("해제된 주소를 계속 쓴다"),
];

/** 뮤텍스와 세마포어: 열쇠 1개는 소유자만 쥐고 풀고, 허가증은 남은 수만 센다 */
const mutexSemaphoreCount = (): string[] => [
  rect(10, 6, 220, 84, 10, "k-soft"),
  text(120, 20, "뮤텍스 (열쇠 1개)"),
  ...cell(62, 52, "A가 쥠", "ink", 80, 30),
  ...cell(178, 52, "B 대기", "acc", 80, 30),
  text(120, 78, "푸는 것도 A만 한다"),
  rect(10, 100, 220, 100, 10, "k-soft"),
  text(120, 114, "세마포어 (허가증 2장)"),
  ...cell(46, 150, "A 사용", "ink", 64, 30),
  ...cell(120, 150, "B 사용", "ink", 64, 30),
  ...cell(194, 150, "C 대기", "acc", 64, 30),
  text(120, 184, "남은 허가증 수만 센다"),
  headline("뮤텍스는 소유자, 세마포어는 개수"),
];

/** 프로세스와 스레드: 한 프로세스의 스레드는 메모리를 함께 쓰고 스택만 따로 가진다. 다른 프로세스와는 OS 통로로만 통신 */
const processThreadSpace = (): string[] => [
  rect(8, 6, 224, 108, 10, "k-soft"),
  text(120, 18, "프로세스 A (주소 공간 하나)"),
  rect(18, 28, 204, 30, 8, "k-boxa"),
  text(120, 43, "코드·힙 (스레드가 함께 씀)"),
  ...cell(66, 88, "스레드1 스택", "ink", 96, 30),
  ...cell(174, 88, "스레드2 스택", "ink", 96, 30),
  rect(8, 134, 100, 70, 10, "k-soft"),
  text(58, 146, "프로세스 B"),
  ...cell(58, 180, "자기 메모리", "ink", 84, 30),
  ...arrow(110, 176, 138, 176),
  ...cell(182, 176, "OS 파이프", "ink", 84, 30),
  ...arrow(182, 160, 182, 118),
  headline("스레드는 공유, 프로세스는 분리"),
];

/** 우선순위 역전: 낮은 L이 락을 쥔 채 밀려나고, 락을 기다리는 높은 H는 중간 M보다 늦어진다 */
const priorityInversionChain = (): string[] => [
  ...cell(62, 30, "H (높음)", "acc", 96, 30),
  text(62, 54, "락을 기다림"),
  ...arrow(62, 62, 62, 92),
  ...cell(62, 112, "L (낮음)", "ink", 96, 30),
  text(62, 136, "락을 쥐고 있음"),
  ...cell(178, 112, "M (중간)", "ink", 96, 30),
  text(178, 136, "CPU를 차지함"),
  ...arrow(150, 112, 114, 112, "acc"),
  text(150, 84, "L을 밀어냄"),
  rect(14, 156, 212, 38, 8, "k-soft"),
  text(120, 169, "L이 못 달려 락을 못 풂"),
  text(120, 185, "그래서 H가 M보다 늦어짐"),
  headline("낮은 쪽이 높은 쪽을 막는다"),
];

/** 시스템 콜: 사용자 모드의 프로그램은 장치에 직접 못 닿고, 커널에 맡겨 요청한다 */
const systemCallModes = (): string[] => [
  rect(10, 6, 220, 62, 10, "k-soft"),
  text(120, 18, "사용자 모드"),
  ...cell(120, 46, "일반 프로그램", "ink", 112, 28),
  rect(10, 90, 220, 112, 10, "k-soft"),
  text(190, 102, "커널 모드"),
  ...cell(62, 138, "커널", "ink", 70, 28),
  ...cell(178, 168, "디스크", "ink", 70, 28),
  ...arrow(100, 62, 84, 124),
  ...tag(76, 92, 1),
  text(150, 78, "시스템 콜"),
  ...arrow(88, 150, 146, 164),
  ...tag(124, 140, 2),
  headline("장치는 커널만 만진다"),
];

/** TOCTOU: 검사와 사용 사이의 틈에 공격자가 대상을 바꿔 치운다 */
const toctouGap = (): string[] => [
  ...cell(120, 26, "검사: 내 파일인가?", "ink", 190, 30),
  ...tag(24, 26, 1),
  ...arrow(120, 44, 120, 74),
  rect(14, 78, 212, 52, 8, "k-boxa"),
  text(120, 94, "틈: 공격자가 링크를 바꿈"),
  text(120, 114, "내 파일 → 남의 파일"),
  ...arrow(120, 134, 120, 164),
  ...cell(120, 182, "사용: 남의 파일을 엶", "acc", 190, 30),
  ...tag(24, 182, 2),
  headline("검사한 것과 쓰는 것이 다르다"),
];

/** 기아 상태: 짧은 작업이 계속 먼저 들어가 긴 작업 C는 차례가 오지 않는다 */
const starvationQueue = (): string[] => [
  text(120, 14, "자원 하나 (프린터)"),
  ...cell(120, 42, "A 실행", "ink", 80, 28),
  text(120, 66, "끝나면 또 짧은 작업"),
  rect(14, 82, 212, 76, 8, "k-soft"),
  text(120, 94, "대기줄"),
  ...cell(50, 128, "B 짧음", "ink", 60, 30),
  ...cell(118, 128, "D 짧음", "ink", 60, 30),
  ...cell(188, 128, "C 긴 작업", "acc", 70, 30),
  text(120, 176, "짧은 것이 계속 앞지름"),
  text(120, 194, "C는 영영 못 받음"),
  headline("한 작업만 계속 밀린다"),
];

/** 정수 오버플로: 곱이 32비트 칸에 안 들어가면 한 바퀴 돌아 작은 값이 되고, 작은 공간만 얻는다 */
const integerOverflowWrap = (): string[] => [
  ...cell(120, 26, "268435457 × 16", "ink", 190, 30),
  ...arrow(120, 44, 120, 70),
  text(120, 84, "32비트 최대 4294967295"),
  text(120, 102, "실제 곱: 4294967312"),
  ...arrow(120, 112, 120, 140),
  text(188, 128, "넘쳐서 돈다"),
  ...cell(120, 158, "남는 값: 16", "acc", 120, 30),
  text(120, 190, "16바이트만 확보하고"),
  text(120, 208, "많이 복사해 넘침"),
  headline("넘치면 작은 값이 된다"),
];

/** 이중 해제: 같은 블록이 가용 목록에 두 번 올라가 서로 다른 두 요청에 내어진다 */
const doubleFreeList = (): string[] => [
  ...cell(56, 24, "free(p)", "ink", 80, 28),
  ...arrow(98, 24, 128, 24),
  ...cell(186, 24, "목록: 블록", "ink", 92, 28),
  ...tag(20, 50, 1),
  ...cell(56, 82, "free(p) 또 호출", "acc", 100, 28),
  ...arrow(110, 82, 128, 82, "acc"),
  ...cell(186, 82, "목록: 블록 2번", "acc", 92, 28),
  ...tag(20, 108, 2),
  rect(14, 122, 212, 70, 8, "k-soft"),
  ...cell(60, 148, "요청 A", "ink", 64, 26),
  ...cell(180, 148, "요청 B", "ink", 64, 26),
  ...arrow(60, 162, 96, 176, "acc"),
  ...arrow(180, 162, 144, 176, "acc"),
  ...cell(120, 180, "같은 블록", "acc", 80, 22),
  headline("한 블록을 둘이 쓰게 된다"),
];

/** 메모리 누수: 요청마다 조금씩 돌려주지 않아 쓰는 양이 한도에 닿는다 */
const memoryLeakGrowth = (): string[] => [
  path("M30 190H222M30 190V24", "k-ink"),
  rect(40, 160, 22, 30, 3, "k-box"),
  rect(72, 140, 22, 50, 3, "k-box"),
  rect(104, 118, 22, 72, 3, "k-box"),
  rect(136, 92, 22, 98, 3, "k-box"),
  rect(168, 62, 22, 128, 3, "k-boxa"),
  path("M30 40H222", "k-soft"),
  text(180, 32, "메모리 한도"),
  text(120, 206, "시간이 갈수록 요청이 쌓임"),
  text(94, 76, "해제 안 한 양"),
  headline("돌려주지 않아 계속 쌓인다"),
];

/** 명령어 인젝션: 입력의 세미콜론에서 셸이 명령을 둘로 나눠 둘 다 실행한다 */
const commandInjectionSplit = (): string[] => [
  ...cell(120, 26, "입력: 8.8.8.8; ls", "acc", 170, 30),
  ...arrow(120, 44, 120, 74),
  text(120, 90, "셸이 ; 에서 나눔"),
  ...cell(62, 130, "ping 8.8.8.8", "ink", 100, 30),
  ...cell(178, 130, "ls", "acc", 84, 30),
  ...arrow(100, 100, 74, 114),
  ...arrow(140, 100, 168, 114, "acc"),
  text(62, 156, "의도한 명령"),
  text(178, 156, "덧붙은 명령"),
  rect(14, 172, 212, 28, 8, "k-soft"),
  text(120, 186, "둘 다 서버 권한으로 실행"),
  headline("입력이 명령이 된다"),
];

/** CORS: 요청은 도착하지만, 서버가 출처를 허용해야 스크립트가 응답을 읽는다 */
const corsOrigin = (): string[] => [
  ...cell(56, 36, "evil.example", "acc", 92, 30),
  text(56, 60, "스크립트"),
  ...cell(184, 36, "bank.example", "ink", 92, 30),
  text(184, 60, "은행 API"),
  ...arrow(104, 30, 136, 30),
  ...tag(120, 14, 1),
  text(120, 100, "요청은 그대로 도착"),
  ...arrow(184, 74, 184, 128),
  ...tag(210, 100, 2),
  rect(14, 134, 212, 36, 8, "k-boxa"),
  text(120, 152, "허용 헤더: evil 출처"),
  ...arrow(56, 174, 56, 74, "acc"),
  ...tag(34, 108, 3),
  text(120, 190, "허용 헤더가 있어 읽힘"),
  headline("허용을 잘못 열면 읽힌다"),
];

/** 슬로로리스: 느린 연결이 동시 연결 칸을 모두 차지해 정상 사용자가 거절된다 */
const slowlorisSlots = (): string[] => [
  text(120, 14, "웹 서버: 동시 연결 칸"),
  ...[0, 1, 2, 3, 4, 5].flatMap((i) => [rect(20 + i * 35, 26, 30, 30, 5, "k-boxa")]),
  text(120, 72, "6칸 모두 느린 연결"),
  ...person(50, 120, "attacker"),
  text(50, 164, "공격자"),
  ...arrow(76, 118, 110, 90, "acc"),
  text(150, 108, "헤더를 조금씩"),
  ...person(190, 150, "user"),
  text(190, 194, "정상 사용자"),
  xmark(150, 150),
  headline("칸이 차서 새 연결은 거절"),
];

/** CSRF: 함정 페이지의 숨은 요청에 브라우저가 은행 쿠키를 자동으로 붙여, 은행은 진짜 요청으로 믿고 처리한다 */
const csrfCookie = (): string[] => [
  ...cell(120, 22, "함정 페이지를 열음", "acc", 170, 28),
  ...arrow(120, 38, 120, 66, "acc"),
  text(178, 52, "숨은 송금 요청"),
  ...cell(56, 90, "내 브라우저", "ink", 92, 28),
  ...cookie(56, 124),
  text(56, 148, "은행 쿠키 보유"),
  ...arrow(104, 90, 142, 90, "acc"),
  text(122, 116, "쿠키 자동 첨부"),
  ...cell(188, 90, "은행 서버", "ink", 80, 28),
  rect(14, 160, 212, 30, 8, "k-boxa"),
  text(120, 175, "쿠키가 맞아 송금 실행"),
  ...arrow(188, 106, 188, 136, "def"),
  text(188, 150, "토큰 검사"),
  headline("쿠키만 믿으면 속는다"),
];

/** XSS: 공격자가 심은 스크립트가 서버에 저장되었다가 다른 사용자의 브라우저에서 실행되어 쿠키를 보낸다 */
const xssStored = (): string[] => [
  ...cell(60, 24, "공격자", "acc", 76, 26),
  ...arrow(98, 24, 134, 24, "acc"),
  text(96, 46, "스크립트 글쓰기"),
  ...cell(184, 24, "웹 서버", "ink", 76, 26),
  text(212, 46, "글을 저장"),
  ...arrow(184, 56, 184, 90),
  text(140, 74, "페이지 열람"),
  ...cell(184, 108, "피해자 브라우저", "ink", 100, 26),
  rect(14, 130, 212, 30, 8, "k-boxa"),
  text(120, 145, "스크립트가 그 사이트 코드로 실행"),
  ...arrow(120, 164, 120, 190, "acc"),
  text(120, 202, "쿠키를 공격자에게 전송"),
  headline("입력이 코드로 실행된다"),
];

/** SQL 인젝션: 입력이 쿼리 문장의 일부가 되어 조건이 항상 참이 되고, 방어는 입력을 값으로만 넘긴다 */
const sqlInjectionQuery = (): string[] => [
  ...cell(120, 24, "입력: ' OR 1=1", "acc", 170, 28),
  ...arrow(120, 40, 120, 68, "acc"),
  text(120, 82, "쿼리 문장에 그대로 섞임"),
  ...cell(120, 112, "WHERE id='' OR 1=1", "acc", 190, 28),
  ...arrow(120, 128, 120, 154, "acc"),
  text(120, 168, "조건이 항상 참"),
  ...cell(120, 192, "모든 사용자 반환", "acc", 150, 26),
  headline("입력이 명령이 된다"),
];

/** SSRF: 공격자가 서버를 시켜 바깥에서는 못 닿는 내부 주소를 대신 요청하게 한다 */
const ssrfProxy = (): string[] => [
  ...cell(44, 40, "공격자", "acc", 72, 28),
  ...arrow(82, 40, 116, 40, "acc"),
  text(100, 70, "내부 주소 URL"),
  ...cell(160, 40, "웹 서버", "ink", 80, 28),
  rect(14, 104, 212, 84, 10, "k-soft"),
  text(120, 178, "내부망 (바깥에선 못 닿음)"),
  ...cell(120, 142, "메타데이터 서버", "ink", 130, 26),
  ...arrow(160, 56, 160, 126),
  text(198, 90, "대신 요청"),
  ...arrow(76, 126, 76, 60, "acc"),
  text(40, 90, "응답 전달"),
  headline("서버가 내부를 열어 준다"),
];

/** TLS 핸드셰이크: 인사와 키 조각을 주고받고 인증서로 서버를 확인한 뒤 암호화 통신을 시작한다 */
const tlsHandshake = (): string[] => [
  path("M52 90V232M188 90V232", "k-soft"),
  ...pc(52, 36, "클라이언트"),
  ...server(188, 36, "서버"),
  ...arrow(56, 104, 184, 116),
  text(120, 94, "1 인사 + 키 조각"),
  ...arrow(184, 148, 56, 160),
  text(120, 138, "2 인증서 + 키 조각"),
  ...arrow(56, 192, 184, 204),
  text(120, 182, "3 암호화 통신 시작"),
  headline("확인한 뒤 암호화한다"),
];

/** DNS 스푸핑: 공격자가 먼저 보낸 가짜 답이 리졸버 캐시에 남아 사용자를 가짜 서버로 보낸다 */
const dnsSpoofingCache = (): string[] => [
  ...pc(36, 40, "사용자"),
  ...arrow(64, 36, 94, 36),
  text(80, 20, "질문"),
  ...server(120, 40, "리졸버"),
  ...arrow(176, 36, 148, 36, "acc"),
  text(170, 20, "가짜 답"),
  ...person(204, 40, "attacker", "공격자"),
  ...arrow(120, 90, 120, 112, "acc"),
  ...cell(120, 130, "캐시: 은행 = 가짜 주소", "acc", 200, 28),
  ...arrow(120, 146, 120, 170, "acc"),
  ...cell(120, 188, "가짜 서버로 접속", "acc", 150, 26),
  headline("가짜 답이 캐시에 남는다"),
];

/** 예외 전파: 예외가 난 프레임부터 처리할 곳을 찾을 때까지 프레임을 하나씩 버리며 올라간다 */
const exceptionPropagation = (): string[] => [
  path("M8 202H132", "k-ink"),
  ...plate(14, 40, { label: "C() 예외!", tone: "acc" }),
  ...plate(14, 90, { label: "B() 건너뜀" }),
  ...plate(14, 140, { label: "A() catch" }),
  ...arrow(160, 190, 160, 50, "acc"),
  text(196, 110, "프레임을 버림"),
  text(70, 22, "예외 발생"),
  text(70, 188, "여기서 처리"),
  headline("처리할 곳까지 올라간다"),
];

/** SVG 파일 내용(요소 하나가 한 줄). checkFigureSvg가 요구하는 xmlns·viewBox를 붙인다 */
export const renderSvg = (d: FigureDesign) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240">\n${d.parts.join("\n")}\n</svg>\n`;

export const FIGURES: FigureDesign[] = [
  { id: "tcp-handshake-arrows", parts: tcpHandshake() },
  { id: "call-stack-plates", parts: callStackPlates() },
  { id: "stack-overflow-limit", parts: stackOverflowLimit() },
  { id: "arp-spoofing-detour", parts: arpDetour() },
  { id: "ssl-stripping-path", parts: sslStrippingPath() },
  { id: "clickjacking-layers", parts: clickjackingLayers() },
  { id: "race-condition-lost-update", parts: raceConditionLostUpdate() },
  { id: "syn-flood-queue", parts: synFloodQueue() },
  { id: "session-hijacking-cookie", parts: sessionHijackingCookie() },
  { id: "page-fault-path", parts: pageFaultPath() },
  { id: "context-switch-states", parts: contextSwitchStates() },
  { id: "idor-id-swap", parts: idorIdSwap() },
  { id: "dns-resolution-chain", parts: dnsResolutionChain() },
  { id: "dns-amplification-reflect", parts: dnsAmplificationReflect() },
  { id: "port-scan-probes", parts: portScanProbes() },
  { id: "path-traversal-escape", parts: pathTraversalEscape() },
  { id: "jwt-forgery-signature", parts: jwtForgerySignature() },
  { id: "password-hashing-salt", parts: passwordHashingSalt() },
  { id: "buffer-overflow-frame", parts: bufferOverflowFrame() },
  { id: "use-after-free-dangling", parts: useAfterFreeDangling() },
  { id: "mutex-semaphore-count", parts: mutexSemaphoreCount() },
  { id: "process-thread-space", parts: processThreadSpace() },
  { id: "priority-inversion-chain", parts: priorityInversionChain() },
  { id: "system-call-modes", parts: systemCallModes() },
  { id: "toctou-gap", parts: toctouGap() },
  { id: "starvation-queue", parts: starvationQueue() },
  { id: "integer-overflow-wrap", parts: integerOverflowWrap() },
  { id: "double-free-list", parts: doubleFreeList() },
  { id: "memory-leak-growth", parts: memoryLeakGrowth() },
  { id: "command-injection-split", parts: commandInjectionSplit() },
  { id: "cors-origin", parts: corsOrigin() },
  { id: "slowloris-slots", parts: slowlorisSlots() },
  { id: "csrf-cookie", parts: csrfCookie() },
  { id: "xss-stored", parts: xssStored() },
  { id: "sql-injection-query", parts: sqlInjectionQuery() },
  { id: "ssrf-proxy", parts: ssrfProxy() },
  { id: "tls-handshake-steps", parts: tlsHandshake() },
  { id: "dns-spoofing-cache", parts: dnsSpoofingCache() },
  { id: "exception-propagation-unwind", parts: exceptionPropagation() },
];
