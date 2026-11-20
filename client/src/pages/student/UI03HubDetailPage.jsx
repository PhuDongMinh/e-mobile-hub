import { Navigate, useParams, useSearchParams } from 'react-router-dom';

export default function UI03HubDetailPage() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const tab = searchParams.get('tab');

  if (tab === 'parking' || tab === 'charging') {
    const mode = tab === 'charging' ? 'charge' : 'park';
    return <Navigate to={`/student/hub/${id}/parking-charging?mode=${mode}`} replace />;
  }

  return <Navigate to={`/student/hub/${id}/vehicle`} replace />;
}
