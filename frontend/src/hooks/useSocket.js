import { useContext } from 'react';
import SocketContext from '../contexts/SocketContextValue';

export default function useSocket() {
  const context = useContext(SocketContext);
  if (!context) {
    throw new Error('useSocket deve ser utilizado dentro de um SocketProvider');
  }
  return context;
}
