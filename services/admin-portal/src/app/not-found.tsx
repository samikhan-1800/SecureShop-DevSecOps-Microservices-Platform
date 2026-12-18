import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="card">
      <div className="state">
        <h3>Page not found</h3>
        <p>This admin page does not exist.</p>
        <Link href="/" className="btn btn--primary">
          Back to dashboard
        </Link>
      </div>
    </div>
  );
}
