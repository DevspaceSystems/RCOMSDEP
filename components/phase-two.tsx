import Link from "next/link";
import { Icon } from "@/components/icon";
import { PageHead } from "@/components/ui";

export function PhaseTwo({
  eyebrow,
  title,
  subtitle,
  icon,
  bullets,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  icon: string;
  bullets: string[];
}) {
  return (
    <>
      <PageHead eyebrow={eyebrow} title={title} subtitle={subtitle} />
      <div className="card card-pad" style={{ maxWidth: 780 }}>
        <div className="row" style={{ gap: 14, alignItems: "flex-start" }}>
          <span className="quick-ico tone-blue" style={{ width: 44, height: 44 }}>
            <Icon name={icon} size={20} />
          </span>
          <div style={{ minWidth: 0 }}>
            <div className="card-title" style={{ marginBottom: 4 }}>
              Phase 2 — this module is on the way
            </div>
            <p className="muted small" style={{ marginBottom: 12 }}>
              The {title.toLowerCase()} module is part of the next delivery phase. Its data model and
              permissions are already defined, so no records are lost — the screens are being rebuilt.
            </p>
            <ul className="stack" style={{ gap: 6, paddingLeft: 18, listStyle: "disc" }}>
              {bullets.map((bullet) => (
                <li className="small muted" key={bullet}>
                  {bullet}
                </li>
              ))}
            </ul>
            <div className="form-actions" style={{ justifyContent: "flex-start", marginTop: 18 }}>
              <Link className="btn btn-primary btn-sm" href="/">
                <Icon name="dashboard" size={14} /> Back to dashboard
              </Link>
              <Link className="btn btn-sm" href="/memos">
                Open memos
              </Link>
            </div>
          </div>
        </div>
      </div>
      <p className="page-footer">
        Phase 1 covers authentication, dashboard, memos, approvals, projects, admin and notifications.
      </p>
    </>
  );
}
