import React from 'react';
import { BrowserRouter } from 'react-router-dom';
import AppRouter from './router.js';
import { AuthProvider } from '../features/auth/AuthContext.js';

export default function App(): React.ReactElement {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRouter />
      </AuthProvider>
    </BrowserRouter>
  );
}
