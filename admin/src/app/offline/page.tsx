export default function OfflinePage() {
  return <main style={{ minHeight:"100vh", display:"grid", placeItems:"center", padding:24, textAlign:"center" }}><section><h1>You are offline</h1><p>Previously cached questions and pending surveys remain available. Reconnect to synchronize.</p><a className="button button-primary" href="/dashboard">Open dashboard</a></section></main>;
}
