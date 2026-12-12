import { Suspense, lazy, useEffect, useState } from "react";
import { Link, NavLink, Outlet, ScrollRestoration, useLocation } from "react-router";
import { loginPath } from "./features/auth/safeNext.ts";
import { auth, startAuth, useAuth } from "./features/auth/store.ts";
import { useGuestReads } from "./features/progress/guest.ts";
import { startProgress } from "./features/progress/store.ts";
import { LoginIcon, LogoutIcon, MoonIcon, SunIcon } from "./icons.tsx";
import { Logo } from "./logo/Logo.tsx";
import { titleOf, usePageMeta } from "./pageMeta.ts";
import { applyTheme, readStoredTheme, storeTheme, systemDarkQuery, type Theme } from "./theme.ts";

// 로그인 전 완독 기록 옮기기(FR-PRG-07): 로그인했고 이 브라우저에 기록이 남았을 때만 받는다(홈 묶음에 넣지 않는다)
const GuestMigrate = lazy(() => import("./features/progress/GuestMigrate.tsx"));

function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.dataset.theme === "dark" ? "dark" : "light"));

  // 직접 고른 적이 없으면 OS 설정이 바뀔 때 따라간다
  useEffect(() => {
    const query = systemDarkQuery();
    const follow = () => {
      if (readStoredTheme()) return;
      const next = query.matches ? "dark" : "light";
      applyTheme(next);
      setTheme(next);
    };
    query.addEventListener("change", follow);
    return () => query.removeEventListener("change", follow);
  }, []);

  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    applyTheme(next);
    storeTheme(next);
    setTheme(next);
  };

  return (
    <button type="button" className="icon-btn" aria-label="다크 모드" aria-pressed={theme === "dark"} onClick={toggle}>
      {theme === "dark" ? <SunIcon /> : <MoonIcon />}
    </button>
  );
}

/** 상단바 계정 영역(FR-AUTH-04): 로그아웃 상태면 로그인 버튼, 로그인 상태면 이메일과 로그아웃. 진행 현황·계정 설정은 6단계(/me) */
function AccountBar() {
  const state = useAuth();
  const { pathname, search } = useLocation();
  const [busy, setBusy] = useState(false);
  // 랜딩(/)은 인증 구현을 받지 않는다: 저장된 로그인이 있으면 이미 /terms로 갔으므로 로그인 버튼을 바로 보인다
  if (state.status === "loading" && pathname !== "/") return <span className="account-slot" aria-hidden="true" />;
  if (state.status === "user") {
    const signOut = async () => {
      setBusy(true);
      try {
        await auth.signOut();
      } finally {
        setBusy(false);
      }
    };
    return (
      <div className="account-bar">
        <span className="account-email" title={state.email}>
          {state.email}
        </span>
        {/* 좁은 화면(639px 이하)에서는 글자를 시각적으로만 숨기고 아이콘 크기로 줄인다. 버튼 이름("로그아웃")은 그대로 */}
        <button type="button" className="btn btn-sm btn-tool" onClick={signOut} disabled={busy}>
          <span className="btn-label">로그아웃</span>
          <span className="btn-icon">
            <LogoutIcon />
          </span>
        </button>
      </div>
    );
  }
  // 계정 화면에서는 돌아갈 곳을 다시 붙이지 않는다(로그인 → 로그인 고리 방지)
  const to = pathname.startsWith("/auth/") ? "/auth/login" : loginPath(pathname + search);
  return (
    <Link to={to} className="btn btn-sm btn-tool">
      <span className="btn-label">로그인</span>
      <span className="btn-icon">
        <LoginIcon />
      </span>
    </Link>
  );
}

export default function Layout() {
  const user = useAuth();
  const { pathname } = useLocation();
  const landing = pathname === "/";
  usePageMeta(titleOf(pathname)); // 정해진 화면의 탭 제목(용어 상세·404는 그 화면이 정한다)
  // 한 번 띄운 옮기기 안내는 기록을 다 옮겨 비어도 결과("n개를 옮겼어요")를 보일 수 있게 로그인 동안 남겨 둔다
  const guestCount = useGuestReads().length;
  const [guestShown, setGuestShown] = useState(false);
  useEffect(() => setGuestShown((v) => (user.status === "user" ? v || guestCount > 0 : false)), [user.status, guestCount]);
  // 첫 화면을 그린 뒤 저장된 로그인 상태를 읽는다(인증 구현은 이때 따로 받는다). 랜딩(/)에서는 받지 않고, 다른 화면으로 가면 그때 시작한다
  useEffect(() => {
    if (landing) return;
    startAuth();
    startProgress(); // 로그인 상태를 따라 학습 기록을 불러오고 비운다
  }, [landing]);
  return (
    <>
      {/* 새 화면은 맨 위에서, 뒤로 가기는 떠난 자리에서 시작한다. 데이터 라우터에서는 인라인 스크립트를 내지 않으므로 CSP(script-src 'self')와 맞는다 */}
      <ScrollRestoration />
      <div className="page">
        <header className="glass topbar">
          <Link to={user.status === "user" ? "/terms" : "/"} className="logo">
            <Logo variant="full" />
            <Logo variant="compact" />
            <Logo variant="icon" />
            <span className="visually-hidden">시각화 사전</span>
          </Link>
          <nav className={user.status === "user" ? "topbar-nav is-user" : "topbar-nav"} aria-label="주 메뉴">
            <NavLink to="/terms" end>
              색인
            </NavLink>
            <NavLink to="/about">소개</NavLink>
            {user.status === "user" && <NavLink to="/me">내 단어장</NavLink>}
          </nav>
          <div className="spacer" />
          <AccountBar />
          <ThemeToggle />
        </header>
        <main className="stack">
          {user.status === "user" && guestShown && (
            <Suspense fallback={null}>
              <GuestMigrate />
            </Suspense>
          )}
          <Outlet />
        </main>
        <footer className="site-footer">
          <Link to="/about">소개</Link>
          <Link to="/privacy">개인정보처리방침</Link>
          <span>문의 visualdict.help@gmail.com</span>
          {/* 출처는 그 그림(랜딩 그림 1)이 있는 쪽에만 */}
          {(landing || pathname === "/about") && (
            <span>
              첫 쪽 그림 1의 사람: <a href="https://www.openpeeps.com/" rel="noopener noreferrer">Open Peeps</a>(Pablo Stanley, CC0)
            </span>
          )}
        </footer>
      </div>
    </>
  );
}
