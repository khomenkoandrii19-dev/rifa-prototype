'use client';

import { useState, useEffect, useCallback } from 'react';
import { v4 as uuidv4 } from 'uuid';

// Use relative URL for same-origin API calls
const API_URL = '';

interface Campaign {
  id: string;
  name: string;
  description: string;
  prize_description: string;
  total_numbers: number;
  price_per_number: number;
  status: string;
  sold_count: number;
  reserved_count: number;
}

interface NumberData {
  number: number;
  status: string;
  effective_status: string;
}

interface Toast {
  message: string;
  type: 'success' | 'error' | 'warning';
}

export default function Home() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [selectedCampaign, setSelectedCampaign] = useState<Campaign | null>(null);
  const [numbers, setNumbers] = useState<NumberData[]>([]);
  const [selectedNumbers, setSelectedNumbers] = useState<number[]>([]);
  const [myReservedNumbers, setMyReservedNumbers] = useState<number[]>([]);
  const [sessionId, setSessionId] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [reservationTimer, setReservationTimer] = useState<number | null>(null);
  const [isClient, setIsClient] = useState(false);

  // Initialize sessionId on client only
  useEffect(() => {
    setIsClient(true);
    const stored = localStorage.getItem('sessionId');
    if (stored) {
      setSessionId(stored);
    } else {
      const newId = uuidv4();
      localStorage.setItem('sessionId', newId);
      setSessionId(newId);
    }
  }, []);

  // Show toast notification
  const showToast = (message: string, type: 'success' | 'error' | 'warning') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 5000);
  };

  // Fetch campaigns
  useEffect(() => {
    fetch(`${API_URL}/api/campaigns`)
      .then(res => res.json())
      .then(data => {
        setCampaigns(data);
        if (data.length > 0) {
          setSelectedCampaign(data[0]);
        }
      })
      .catch(err => {
        console.error('Error fetching campaigns:', err);
        showToast('Erro ao carregar campanhas', 'error');
      });
  }, []);

  // Fetch numbers for selected campaign
  const fetchNumbers = useCallback(async () => {
    if (!selectedCampaign) return;

    try {
      const res = await fetch(`${API_URL}/api/campaigns/${selectedCampaign.id}`);
      const data = await res.json();
      setNumbers(data.numbers);
    } catch (err) {
      console.error('Error fetching numbers:', err);
    }
  }, [selectedCampaign]);

  useEffect(() => {
    fetchNumbers();
    const interval = setInterval(fetchNumbers, 3000);
    return () => clearInterval(interval);
  }, [fetchNumbers]);

  // Handle number selection
  const toggleNumber = (num: number) => {
    const numberData = numbers.find(n => n.number === num);
    if (!numberData) return;

    const effectiveStatus = numberData.effective_status || numberData.status;
    if (effectiveStatus === 'sold') return;
    if (effectiveStatus === 'reserved' && !myReservedNumbers.includes(num)) return;

    setSelectedNumbers(prev => {
      if (prev.includes(num)) {
        return prev.filter(n => n !== num);
      } else {
        return [...prev, num].sort((a, b) => a - b);
      }
    });
  };

  // Reserve selected numbers
  const handleReserve = async () => {
    if (selectedNumbers.length === 0 || !selectedCampaign) return;

    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/api/reserve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          campaignId: selectedCampaign.id,
          numbers: selectedNumbers,
          sessionId
        })
      });

      const data = await res.json();

      if (res.ok) {
        showToast(data.message, 'success');
        setMyReservedNumbers(prev => [...prev, ...selectedNumbers]);
        setSelectedNumbers([]);
        setReservationTimer(data.expiresIn);
        fetchNumbers();
      } else {
        showToast(data.message || 'Erro ao reservar números', 'error');
        fetchNumbers();
      }
    } catch (err) {
      console.error('Error reserving:', err);
      showToast('Erro de conexão', 'error');
    } finally {
      setLoading(false);
    }
  };

  // Simulate payment confirmation
  const handleConfirmPayment = async () => {
    if (myReservedNumbers.length === 0 || !selectedCampaign) return;

    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/api/confirm-payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          campaignId: selectedCampaign.id,
          numbers: myReservedNumbers,
          sessionId
        })
      });

      const data = await res.json();

      if (res.ok) {
        showToast(data.message, 'success');
        setMyReservedNumbers([]);
        setReservationTimer(null);
        fetchNumbers();
      } else {
        showToast(data.message || 'Erro ao confirmar pagamento', 'error');
      }
    } catch (err) {
      console.error('Error confirming payment:', err);
      showToast('Erro de conexão', 'error');
    } finally {
      setLoading(false);
    }
  };

  // Timer countdown
  useEffect(() => {
    if (reservationTimer === null || reservationTimer <= 0) return;

    const interval = setInterval(() => {
      setReservationTimer(prev => {
        if (prev === null || prev <= 1) {
          setMyReservedNumbers([]);
          showToast('Tempo de reserva expirado', 'warning');
          return null;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [reservationTimer]);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const getNumberClass = (num: number) => {
    const numberData = numbers.find(n => n.number === num);
    if (!numberData) return 'available';

    if (selectedNumbers.includes(num)) return 'selected';
    if (myReservedNumbers.includes(num)) return 'my-reserved';

    const effectiveStatus = numberData.effective_status || numberData.status;
    return effectiveStatus;
  };

  const totalSelected = selectedNumbers.length;
  const totalPrice = selectedCampaign
    ? totalSelected * parseFloat(selectedCampaign.price_per_number.toString())
    : 0;

  return (
    <main className="min-h-screen p-4 md:p-8">
      <div className="max-w-6xl mx-auto">
        {/* Header */}
        <div className="text-center mb-8">
          <h1 className="text-3xl md:text-4xl font-bold text-gray-800 mb-2">
            Rifa Online - Protótipo
          </h1>
          <p className="text-gray-600">
            Sistema de reserva de números com controle de concorrência
          </p>
          <p className="text-sm text-gray-500 mt-2">
            Session ID: {isClient && sessionId ? sessionId.substring(0, 8) : '...'}...
            <span className="ml-2 text-blue-600">
              (Abra em outra aba para testar concorrência)
            </span>
          </p>
        </div>

        {selectedCampaign && (
          <>
            {/* Campaign Info */}
            <div className="bg-white rounded-xl shadow-lg p-6 mb-6">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between">
                <div>
                  <h2 className="text-2xl font-bold text-gray-800">
                    {selectedCampaign.name}
                  </h2>
                  <p className="text-gray-600 mt-1">{selectedCampaign.description}</p>
                  <p className="text-lg font-semibold text-green-600 mt-2">
                    R$ {parseFloat(selectedCampaign.price_per_number.toString()).toFixed(2)} por número
                  </p>
                </div>
                <div className="mt-4 md:mt-0 text-right">
                  <div className="text-sm text-gray-500">
                    Vendidos: <span className="font-bold text-red-500">{selectedCampaign.sold_count || 0}</span>
                  </div>
                  <div className="text-sm text-gray-500">
                    Reservados: <span className="font-bold text-yellow-500">{selectedCampaign.reserved_count || 0}</span>
                  </div>
                  <div className="text-sm text-gray-500">
                    Total: <span className="font-bold">{selectedCampaign.total_numbers}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Legend */}
            <div className="bg-white rounded-xl shadow-lg p-4 mb-6">
              <div className="flex flex-wrap gap-4 justify-center">
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded bg-green-500"></div>
                  <span className="text-sm">Disponível</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded bg-blue-500"></div>
                  <span className="text-sm">Selecionado</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded bg-purple-500"></div>
                  <span className="text-sm">Minha Reserva</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded bg-yellow-500"></div>
                  <span className="text-sm">Reservado (outro)</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded bg-red-500"></div>
                  <span className="text-sm">Vendido</span>
                </div>
              </div>
            </div>

            {/* Number Grid */}
            <div className="bg-white rounded-xl shadow-lg p-6 mb-6">
              <h3 className="text-lg font-semibold mb-4">Escolha seus números</h3>
              <div className="number-grid">
                {Array.from({ length: selectedCampaign.total_numbers }, (_, i) => i + 1).map(num => (
                  <div
                    key={num}
                    className={`number-cell ${getNumberClass(num)}`}
                    onClick={() => toggleNumber(num)}
                  >
                    {num.toString().padStart(2, '0')}
                  </div>
                ))}
              </div>
            </div>

            {/* Selection Summary & Actions */}
            <div className="bg-white rounded-xl shadow-lg p-6">
              {/* Timer */}
              {reservationTimer !== null && (
                <div className="mb-4 p-4 bg-purple-100 rounded-lg text-center">
                  <p className="text-purple-800 font-semibold">
                    Tempo restante para pagamento: {formatTime(reservationTimer)}
                  </p>
                </div>
              )}

              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div>
                  {selectedNumbers.length > 0 && (
                    <div>
                      <p className="text-gray-600">
                        Números selecionados: <span className="font-bold">{selectedNumbers.join(', ')}</span>
                      </p>
                      <p className="text-xl font-bold text-green-600">
                        Total: R$ {totalPrice.toFixed(2)}
                      </p>
                    </div>
                  )}
                  {myReservedNumbers.length > 0 && (
                    <div className="mt-2">
                      <p className="text-purple-600">
                        Seus números reservados: <span className="font-bold">{myReservedNumbers.join(', ')}</span>
                      </p>
                    </div>
                  )}
                </div>

                <div className="flex gap-3">
                  {selectedNumbers.length > 0 && (
                    <button
                      onClick={handleReserve}
                      disabled={loading}
                      className="px-6 py-3 bg-blue-600 text-white rounded-lg font-semibold hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      {loading ? 'Processando...' : `Reservar ${totalSelected} número(s)`}
                    </button>
                  )}
                  {myReservedNumbers.length > 0 && (
                    <button
                      onClick={handleConfirmPayment}
                      disabled={loading}
                      className="px-6 py-3 bg-green-600 text-white rounded-lg font-semibold hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      {loading ? 'Processando...' : 'Simular Pagamento'}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Instructions */}
            <div className="mt-6 p-4 bg-blue-50 rounded-lg">
              <h4 className="font-semibold text-blue-800 mb-2">Como testar a concorrência:</h4>
              <ol className="list-decimal list-inside text-blue-700 space-y-1 text-sm">
                <li>Abra esta página em duas abas diferentes do navegador</li>
                <li>Cada aba terá um Session ID diferente</li>
                <li>Tente reservar o mesmo número nas duas abas simultaneamente</li>
                <li>Apenas uma aba conseguirá reservar - a outra receberá erro</li>
                <li>Os números reservados ficam amarelos para outros usuários</li>
                <li>Se não pagar em 10 minutos, a reserva expira automaticamente</li>
              </ol>
            </div>
          </>
        )}

        {/* Toast */}
        {toast && (
          <div className={`toast ${toast.type}`}>
            {toast.message}
          </div>
        )}
      </div>
    </main>
  );
}
