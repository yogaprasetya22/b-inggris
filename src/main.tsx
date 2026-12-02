import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { TooltipProvider } from '@/components/ui/tooltip';
import { App } from './App.tsx';
import './index.css';
import { initStudent } from './lib/student.ts';
import { installMobileKeyboardHelper } from './lib/mobileKeyboard.ts';

installMobileKeyboardHelper();

// Kenali siswa dulu supaya semua request pertama sudah membawa kodenya
void initStudent().then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <TooltipProvider>
        <App />
      </TooltipProvider>
    </StrictMode>
  );
});
