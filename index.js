// api/favorite.js (para Vercel - coloque este arquivo em uma pasta 'api' no seu projeto)

// ===== IMPORTAÇÕES =====
const axios = require('axios');
const fs = require('fs');
const path = require('path');

// ===== CONFIGURAÇÃO =====
const COOKIES_FILE = 'cookies.txt'; // Certifique-se de que este arquivo esteja na raiz ou acessível
const DEFAULT_DELAY = 2500; // 2.5 segundos

// ===== FUNÇÃO: LER COOKIES =====
function loadCookies() {
  try {
    const filePath = path.join(process.cwd(), COOKIES_FILE); // process.cwd() para compatibilidade com Vercel
    if (!fs.existsSync(filePath)) {
      console.error('❌ Crie cookies.txt com seus cookies (um por linha)');
      return [];
    }
    return fs.readFileSync(filePath, 'utf8')
      .split('\n')
      .map(c => c.trim())
      .filter(c => c.length > 50);
  } catch (err) {
    console.error('Erro ao carregar cookies:', err.message);
    return [];
  }
}

// ===== FUNÇÃO: PEGAR CSRF =====
async function getCsrfToken(cookie) {
  try {
    const response = await axios.post(
      'https://auth.roblox.com/v2/logout',
      {},
      { headers: { 'Cookie': `.ROBLOSECURITY=${cookie}` }, validateStatus: null, timeout: 5000 }
    );
    return response.headers['x-csrf-token'];
  } catch {
    return null;
  }
}

// ===== FUNÇÃO: CONVERTER PLACE ID PARA UNIVERSE ID =====
async function convertPlaceToUniverseId(placeId) {
  try {
    const response = await axios.get(
      `https://apis.roblox.com/universes/v1/places/${placeId}/universe`,
      { timeout: 5000 }
    );
    return response.data?.universeId || null;
  } catch {
    return null;
  }
}

// ===== FUNÇÃO: VALIDAR GAME ID =====
async function validateGameId(gameId) {
  try {
    const response = await axios.get(
      `https://games.roblox.com/v1/games?universeIds=${gameId}`,
      { timeout: 5000 }
    );
    return response.data?.data?.length > 0;
  } catch {
    return false;
  }
}

// ===== FUNÇÃO: TENTAR FAVORITAR =====
async function tryFavorite(cookie, gameId) {
  try {
    const csrfToken = await getCsrfToken(cookie);
    if (!csrfToken) return { success: false, error: 'Sem CSRF' };

    const response = await axios.post(
      `https://games.roblox.com/v1/games/${gameId}/favorites`,
      { isFavorited: true },
      {
        headers: {
          'Cookie': `.ROBLOSECURITY=${cookie}`,
          'X-CSRF-TOKEN': csrfToken,
          'Content-Type': 'application/json'
        },
        timeout: 10000
      }
    );

    return (response.status === 200 || response.status === 201)
      ? { success: true, method: 'favorites' }
      : { success: false, error: `Status: ${response.status}` };
  } catch (error) {
    return { success: false, error: `API: ${error.response?.status || error.code} - ${error.response?.data?.message || error.message}` };
  }
}

// ===== DELAY =====
function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// ===== FUNÇÃO PRINCIPAL (SERVERLESS PARA VERCEL) =====
module.exports = async (req, res) => {
  // Headers para CORS (ajuste se necessário)
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // Rota raiz (GET /)
  if (req.method === 'GET' && req.url === '/') {
    return res.status(200).json({
      status: 'API ligada',
      exemplo: 'GET /favorite?id=123456 ou POST /favorite com { "gameId": "123456" }'
    });
  }

  // Rota /favorite
  if (req.url.startsWith('/favorite')) {
    const isGet = req.method === 'GET';
    const isPost = req.method === 'POST';

    if (!isGet && !isPost) {
      return res.status(405).json({ error: 'Método não permitido. Use GET ou POST.' });
    }

    let inputId, tempo = DEFAULT_DELAY;

    if (isGet) {
      inputId = req.query.id;
    } else if (isPost) {
      const body = req.body;
      inputId = body?.gameId;
      tempo = body?.delay || DEFAULT_DELAY;
    }

    if (!inputId) {
      return res.status(400).json({ error: 'gameId é obrigatório (via query ?id= ou body { "gameId": "..." })' });
    }

    console.log(`🎯 ID Fornecido: ${inputId}`);

    const cookies = loadCookies();
    if (cookies.length === 0) {
      return res.status(500).json({ error: 'Nenhum cookie válido encontrado.' });
    }

    // Conversão e validação
    let gameId = inputId;
    if (inputId.length > 10) {
      const convertedId = await convertPlaceToUniverseId(inputId);
      if (!convertedId) {
        return res.status(400).json({ error: 'Conversão de Place ID falhou. Forneça um Universe ID válido.' });
      }
      gameId = convertedId;
    }

    if (!(await validateGameId(gameId))) {
      return res.status(400).json({ error: 'Universe ID inválido.' });
    }

    const results = [];
    let success = 0, fail = 0;

    for (let i = 0; i < cookies.length; i++) {
      const result = await tryFavorite(cookies[i], gameId);
      if (result.success) {
        results.push({ status: 'ok', method: result.method });
        success++;
      } else {
        results.push({ status: 'erro', msg: result.error });
        fail++;
      }

      if (i < cookies.length - 1) await delay(tempo);
    }

    return res.status(200).json({
      via: isGet ? 'GET' : 'POST',
      inputId,
      gameId,
      total: cookies.length,
      success,
      fail,
      rate: `${((success / cookies.length) * 100).toFixed(1)}%`,
      results
    });
  }

  // Rota não encontrada
  return res.status(404).json({ error: 'Rota não encontrada.' });
};