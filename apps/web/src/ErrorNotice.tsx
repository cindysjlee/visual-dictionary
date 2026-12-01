// 서버·네트워크·화면 오류 안내: 원인을 단정하지 않고(연결 문제일 수도, 일시적 문제일 수도) 다시 시도와 돌아갈 길을 준다. 오류 내용은 화면에 쓰지 않는다.
// 404는 NotFoundPage. 쓰는 곳: 경로 오류 경계(main.tsx, 렌더·청크 로딩 오류), 용어 상세·목록의 내용 불러오기 실패
import { Link } from "react-router";
import { usePageMeta } from "./pageMeta.ts";

export function ErrorNotice({ title = "문제가 생겼어요." }: { title?: string }) {
  usePageMeta("문제가 생겼어요");
  return (
    <section className="glass card card-lg notice" role="alert">
      <h1>{title}</h1>
      <p>연결이 불안정하거나 일시적인 문제일 수 있어요. 잠시 뒤 다시 시도해 보세요.</p>
      <div className="notice-actions">
        <button type="button" className="btn btn-cta" onClick={() => location.reload()}>
          다시 시도
        </button>
        <Link to="/terms" className="btn">
          용어 목록으로
        </Link>
      </div>
    </section>
  );
}

/** react-router 경로 오류 경계(ErrorBoundary): 기본 화면 대신 위 안내를 머리·바닥 틀 안에 보인다 */
export const RouteError = () => <ErrorNotice />;
