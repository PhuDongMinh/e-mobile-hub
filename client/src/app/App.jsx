import { BrowserRouter } from 'react-router-dom';
import SocketProvider from './providers/SocketProvider.jsx';
import AppRouter from './router.jsx';

export default function App() {
  return (
    <BrowserRouter>
      <SocketProvider>
        <AppRouter />
      </SocketProvider>
    </BrowserRouter>
  );
}
