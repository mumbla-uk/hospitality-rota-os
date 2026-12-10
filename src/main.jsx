import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.jsx';
import HolidayPortal from './HolidayPortal.jsx';
import DeveloperHub from './DeveloperHub.jsx';
import SubAccountPortal from './SubAccountPortal.jsx';

const path = window.location.pathname;
const isDeveloperRoute = path.startsWith('/admin');
const isHolidayRoute = path.startsWith('/holidays');
const isUserLoginRoute = path.startsWith('/userlogin') || path.startsWith('/subaccount');

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {isDeveloperRoute ? (
      <DeveloperHub
        onImpersonateVenue={(venue) => {
          sessionStorage.setItem('nd_impersonate_venue', JSON.stringify(venue));
          window.location.href = '/';
        }}
      />
    ) : isHolidayRoute ? (
      <HolidayPortal />
    ) : isUserLoginRoute ? (
      <SubAccountPortal />
    ) : (
      <App />
    )}
  </StrictMode>
);