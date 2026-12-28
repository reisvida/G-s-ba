import {
  GasNewsClip,
  RadioStationId,
  RadioStationInfo,
  RandomEventType,
  WeatherType,
} from '../types/game';

export const RADIO_STATIONS: RadioStationInfo[] = [
  {
    id: 'bossa_samba',
    frequency: '98.5 FM',
    name: 'Rádio Bossa & Samba',
    shortName: 'Bossa & Samba',
    genre: 'Samba-Rock & Bossa Nova',
    category: 'music',
    tracks: [
      'Brisa de Ipanema — Quarteto Carioca',
      'Samba do Botijão — Trio Vila Nova',
      'Tarde na Praia — João & Violão',
      'Swing da Lapa — Conjunto Atlântico',
    ],
  },
  {
    id: 'sertanejo_raiz',
    frequency: '102.3 FM',
    name: 'Sertanejo & Moda Raiz',
    shortName: 'Sertanejo Raiz',
    genre: 'Sertanejo & Viola Caipira',
    category: 'music',
    tracks: [
      'Estrada do Gás — Zé Neto & Rodrigo',
      'Botijão Cheio, Coração Feliz — Dupla Serra Azul',
      'Poeira na BR-116 — Irmãos da Estrada',
      'Modão da Distribuidora — Tião & Carreiro',
    ],
  },
  {
    id: 'funk_urbano',
    frequency: '105.9 FM',
    name: 'Funk & Batidão Urbano',
    shortName: 'Batidão 105.9',
    genre: 'Tamborzão & Beat de Rua',
    category: 'music',
    tracks: [
      'Entrega Relâmpago — MC Chamas',
      'Subindo o Morro 150 BPM — DJ Vila Nova',
      'Grau de CG na Avenida — MC Pressão',
      'Baile do Depósito — DJ Chama Azul',
    ],
  },
  {
    id: 'rock_estrada',
    frequency: '89.1 FM',
    name: 'Rock & Estrada BR',
    shortName: 'Rock Estrada',
    genre: 'Rock Nacional & Rodovia',
    category: 'music',
    tracks: [
      'Asfalto Quente — Os Entregadores',
      'Válvula Aberta — Banda Cilindro 13',
      'Madrugada na Rodovia — Rota Sul',
      'Motor a Mil — Barão da Serra',
    ],
  },
  {
    id: 'noticias_gas',
    frequency: '94.7 FM',
    name: 'CBN Gás & Mercado',
    shortName: 'CBN Gás News',
    genre: 'Notícias do Mercado de GLP e Trânsito',
    category: 'news',
    tracks: [
      'Boletim Economia GLP ao Vivo',
      'Panorama das Distribuidoras',
      'Giro do Trânsito e Clima',
    ],
  },
  {
    id: 'off',
    frequency: 'OFF',
    name: 'Rádio Desligado',
    shortName: 'Desligado',
    genre: 'Áudio da cabine silenciado',
    category: 'off',
    tracks: ['Sem transmissão'],
  },
];

export const GAS_MARKET_NEWS_CLIPS: GasNewsClip[] = [
  {
    id: 'glp_cotacao',
    tag: 'Mercado GLP',
    headline: 'Demanda por botijão P13 cresce 18% nos bairros residenciais nesta semana',
    detail: 'Revendedores que mantêm estoque cheio no depósito garantem entregas rápidas e gorjetas maiores.',
  },
  {
    id: 'atacado_margem',
    tag: 'Atacado',
    headline: 'Lote no atacado a R$ 62 por botijão amplia margem líquida das distribuidoras',
    detail: 'Especialistas recomendam ampliar a capacidade do depósito antes de contratar novos motoristas.',
  },
  {
    id: 'anp_seguranca',
    tag: 'Segurança ANP',
    headline: 'ANP reforça normas para transporte seguro de botijões P13 em motos e utilitários',
    detail: 'Fixação no bagageiro traseiro e condução sem colisões preservam a válvula e evitam multas.',
  },
  {
    id: 'restaurantes_b2b',
    tag: 'Comércio',
    headline: 'Padarias e restaurantes aumentam pedidos múltiplos de 2 a 4 botijões por entrega',
    detail: 'Veículos como Fiorino, Kombi e Caminhão VUC reduzem viagens de retorno ao depósito.',
  },
  {
    id: 'clima_bonus',
    tag: 'Clima & Consumo',
    headline: 'Frente fria e chuva aceleram consumo doméstico de gás de cozinha na cidade',
    detail: 'Pedidos realizados sob chuva oferecem bônus tarifário de 35% para compensar a pista molhada.',
  },
  {
    id: 'radares_transito',
    tag: 'Trânsito',
    headline: 'Fiscalização eletrônica monitora limite de velocidade nas avenidas principais',
    detail: 'Respeitar os 40 km/h nas áreas urbanas evita multas automáticas no caixa da empresa.',
  },
  {
    id: 'pagamento_cartao',
    tag: 'Vendas',
    headline: 'Pagamento via maquininha de cartão já representa metade das entregas em domicílio',
    detail: 'Agilidade na portaria do cliente aumenta a avaliação por estrelas e o valor da gorjeta.',
  },
  {
    id: 'expansao_filiais',
    tag: 'Expansão',
    headline: 'Abertura de filiais no Centro e Morro reduz distância média das rotas em 40%',
    detail: 'Empresários do setor combinam frota própria e pontos avançados para dominar o mercado.',
  },
];

export function getStationInfo(stationId: RadioStationId): RadioStationInfo {
  return RADIO_STATIONS.find((s) => s.id === stationId) || RADIO_STATIONS[0];
}

export function buildContextualGasNewsClip(params: {
  weather: WeatherType;
  activeEvent: RandomEventType;
  districtName: string;
  stockFull: number;
}): GasNewsClip | null {
  if (params.stockFull <= 2) {
    return {
      id: 'ctx_low_stock',
      tag: 'Alerta Depósito',
      headline: `Estoque baixo (${params.stockFull} un.): abasteça no atacado para não travar entregas`,
      detail: 'Abra o aplicativo Empresa no celular e compre novos botijões P13 a R$ 62.',
    };
  }
  if (params.weather === 'chuva' || params.activeEvent === 'chuva_forte') {
    return {
      id: 'ctx_rain',
      tag: 'Plantão Clima',
      headline: 'Chuva na cidade eleva procura por gás e ativa +35% de bônus nas entregas',
      detail: 'Redobre a atenção nas curvas em pista molhada para manter a integridade da carga.',
    };
  }
  if (params.activeEvent === 'transito_intenso') {
    return {
      id: 'ctx_traffic',
      tag: 'Trânsito Agora',
      headline: `Fluxo intenso perto de ${params.districtName}; use a buzina ou rotas alternativas`,
      detail: 'Motocicletas mantêm agilidade superior entre os cruzamentos congestionados.',
    };
  }
  if (params.activeEvent === 'pico_pedidos') {
    return {
      id: 'ctx_surge',
      tag: 'Plantão GLP',
      headline: 'Pico de chamados emergenciais registrado na central de pedidos do celular',
      detail: 'Clientes pagam adicionais de urgência para entregas concluídas dentro do prazo.',
    };
  }
  return null;
}
