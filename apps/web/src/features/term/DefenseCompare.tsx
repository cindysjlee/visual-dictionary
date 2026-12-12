// 방어 모드 비교표(FR-DTL-07): 행 = 단계, 열 = [방어 없음, ...방어·해결 방법]. 칸 내용은 플레이어와 같은 stepView(compareTable)에서 읽는다.
// 같은 단계는 〃, 막힌 단계는 ■(읽기: 차단), 막힌 뒤는 —. 공격·차단은 색만이 아니라 글자 표지(▲·■)와 명도로도 구분한다. 칸을 누르면 그림 1이 그 모드의 그 단계로 간다
import type { Term } from "@app/content-schema";
import { compareTable, type CompareCell, type Mode } from "@app/content-schema/scene";

// 보이는 표지와 화면 읽기 이름(막힌 단계 제목에는 대개 "차단"·"거부"가 이미 들어 있어 보이는 글자는 ■만)
const MARK: Partial<Record<CompareCell["kind"], [string, string]>> = { blocked: ["■", "차단"], branch: ["↳ 갈림", ""] };

// sameAs: 같은 칸이 무엇과 같은지 화면 읽기에 알리는 말("공격 흐름과", "기본 흐름과": 받침으로 끝나 '과')
function Cell({ cell, sameAs, onJump }: { cell: CompareCell; sameAs: string; onJump: () => void }) {
  if (cell.kind === "stopped" || cell.kind === "none") {
    return (
      <td className={`la-cmp-${cell.kind}`}>
        <span aria-hidden="true">—</span>
        <span className="visually-hidden">{cell.kind === "stopped" ? "진행 안 됨" : "이 흐름은 끝남"}</span>
      </td>
    );
  }
  const attack = cell.tone === "attack";
  return (
    <td className={`la-cmp-${cell.kind}${attack ? " is-attack" : ""}`}>
      <button type="button" className="la-cmp-jump" onClick={onJump}>
        {cell.kind === "same" ? (
          <>
            <span aria-hidden="true">〃</span>
            <span className="visually-hidden">{sameAs} 같음</span>
          </>
        ) : (
          <>
            {MARK[cell.kind] && (
              <span className="la-cmp-mark">
                <span aria-hidden={MARK[cell.kind]![1] ? true : undefined}>{MARK[cell.kind]![0]} </span>
                {MARK[cell.kind]![1] && <span className="visually-hidden">{MARK[cell.kind]![1]}: </span>}
              </span>
            )}
            {attack && (
              <span className="la-cmp-mark">
                <span aria-hidden="true">▲ </span>
                <span className="visually-hidden">위험: </span>
              </span>
            )}
            {cell.title}
            {cell.label && <span className="la-cmp-label la-num">{cell.label}</span>}
          </>
        )}
        <span className="visually-hidden"> 그림 1에서 보기</span>
      </button>
    </td>
  );
}

export function DefenseCompare({ term, onJump }: { term: Term; onJump: (mode: Mode, step: number) => void }) {
  const table = compareTable(term);
  if (!table) return null;
  // 첫 열 이름은 플레이어 모드 탭과 같게(PlayerShell): 해결 방법만 있는 CS 용어는 "기본 흐름", 그 밖은 "공격 흐름"
  const baseName = table.modes.every((i) => term.defenses[i]!.kind === "solution") ? "기본 흐름" : "공격 흐름";
  return (
    // 좁은 화면에서는 표만 가로로 민다(페이지는 밀리지 않는다). 키보드로도 밀 수 있게 초점을 받는다
    <div className="la-cmp-wrap" role="region" aria-labelledby="term-cmp-cap" tabIndex={0}>
      <table className="la-cmp">
        <caption id="term-cmp-cap">
          단계별 비교 <span className="la-cmp-hint">칸을 누르면 그림 1이 그 단계를 보여 준다</span>
        </caption>
        <thead>
          <tr>
            <th scope="col">단계</th>
            <th scope="col">{baseName}</th>
            {table.modes.map((m) => (
              <th scope="col" key={m}>
                {term.defenses[m]!.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, i) => (
            <tr key={i}>
              <th scope="row" className="la-num">
                {i + 1}
              </th>
              {row.map((cell, c) => (
                <Cell key={c} cell={cell} sameAs={`${baseName}과`} onJump={() => onJump(c === 0 ? null : table.modes[c - 1]!, i + 1)} />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
