// 개발·테스트 빌드 전용: 내용이 아직 없는 탭(퀴즈·노트)의 자리 표시. TermPage가 운영이 아닐 때만 동적으로 받으므로
// 운영 묶음에는 이 파일이 없다(check:bundle이 "data-tab-preview"로 확인). 내용이 생기면 이 자리에 퀴즈·노트 화면이 들어간다
import { TAB_LABELS, panelId, type TabId } from "./TermTabs.tsx";

export default function TabPreview({ tab }: { tab: TabId }) {
  return (
    <section className="la-card la-term-tabwip" data-tab-preview={tab} aria-labelledby={`${panelId(tab)}-h`}>
      <h2 id={`${panelId(tab)}-h`}>
        {TAB_LABELS[tab]} <span className="la-term-tabwip-badge">준비 중</span>
      </h2>
      <p>이 탭은 아직 만드는 중이에요. 개발·테스트 빌드에서만 보여요.</p>
    </section>
  );
}
