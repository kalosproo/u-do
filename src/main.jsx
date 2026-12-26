import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import CalendarRefresh from './components/CalendarRefresh'
import UsageSync from './components/UsageSync'
import { AuthProvider } from './context/AuthProvider.jsx'
import { ThemeProvider } from './context/ThemeProvider.jsx'
import { FocusProvider } from './context/FocusProvider.jsx'
import { installGlobalErrorReporting } from './services/errorReporting'
import './services/install'

installGlobalErrorReporting()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ThemeProvider>
      <AuthProvider>
        <CalendarRefresh />
        <UsageSync />
        <FocusProvider>
          <App />
        </FocusProvider>
      </AuthProvider>
    </ThemeProvider>
  </StrictMode>,
)
