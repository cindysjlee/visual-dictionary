import { Link } from "react-router";
import { usePageMeta } from "./pageMeta.ts";

export default function NotFoundPage({ message = "찾는 페이지가 없습니다." }: { message?: string }) {
  usePageMeta("페이지를 찾을 수 없어요");
  return (
    <section className="glass card card-lg notice">
      <h1>{message}</h1>
      <p>주소를 다시 확인하거나, 아래에서 이어서 둘러보세요.</p>
      <div className="notice-actions">
        <Link to="/terms" className="btn btn-cta">
          용어 목록으로
        </Link>
        <Link to="/about" className="btn">
          소개 보기
        </Link>
      </div>
    </section>
  );
}
