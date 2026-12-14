import { describe, expect, it } from 'vitest';

import {
  applyRouting, assemblySteps, associateCnc, eligibleOperationPoles, materialType, mergeCutRows,
  operationPoleBadge, pieceSteps, type PieceInput, type RoutingSettings,
} from './routingRules';

const config: RoutingSettings = {
  revision: 1,
  poles: [{ id: 'polo-1', name: 'Polo 1', active: true }, { id: 'polo-2', name: 'Polo 2', active: true }],
  operations: ['corte', 'folha', 'esquadrejadora', 'orlagem', 'maquinacao', 'marcenaria', 'polimento', 'montagem', 'embalagem'].map(id =>
    ({ id, name: id, short: id.slice(0, 3), active: true, poles: ['polo-2'] })),
  templates: [],
  rules: {
    piece: {
      melamina: ['corte'], folha: ['corte', 'folha', 'esquadrejadora', 'marcenaria', 'polimento'],
      mdf: ['corte', 'marcenaria', 'polimento'], ferragem: [],
    },
    edges: ['orlagem'], cnc: ['maquinacao'], assembly_single: ['embalagem'], assembly_multiple: ['montagem', 'embalagem'],
  },
};

describe('gamas atuais e regras configuradas', () => {
  it('distingue o polo atribuído da elegibilidade em ambos e da atribuição indefinida', () => {
    const both = ['polo-2', 'polo-1'];
    expect(operationPoleBadge('polo-1', 'Polo 1', both).label).toBe('Polo 1');
    expect(operationPoleBadge('polo-2', 'Polo 2', both).label).toBe('Polo 2');
    expect(operationPoleBadge(undefined, null, both)).toEqual({
      label: 'Polo 1/2', description: 'Elegível para Polo 1 e Polo 2. Atribuição pendente.',
    });
    expect(operationPoleBadge(undefined, null, eligibleOperationPoles(config, 'montagem')).label).toBe('Indefinido');
    expect(operationPoleBadge(undefined, null, []).label).toBe('Indefinido');
    expect(operationPoleBadge('polo-3', 'Polo Sul', []).label).toBe('Polo Sul');
  });

  it('mantém a classificação, as condicionais de CNC e orla e a ordem original', () => {
    expect(pieceSteps(config, { placa: 'Melamina', cc: 1 })).toEqual(['corte']);
    expect(pieceSteps(config, { grupo: 'MEL_BRANCO', cf: 1, l1: 'x', cnc: 'X' })).toEqual(['corte', 'orlagem', 'maquinacao']);
    expect(pieceSteps(config, { placa: 'MDF com folha de freixo', lc: 1, c2: 'X', cnc: 'X' }))
      .toEqual(['corte', 'folha', 'esquadrejadora', 'orlagem', 'maquinacao', 'marcenaria', 'polimento']);
    expect(pieceSteps(config, { placa: 'Valchromat', lf: 1 })).toEqual(['corte', 'marcenaria', 'polimento']);
    expect(materialType({ placa: 'Ferragem melamina', cc: 1 })).toBe('ferragem');
    expect(materialType({ placa: 'Ferragens melamina', cc: 1 })).toBe('melamina');
    expect(pieceSteps(config, { placa: 'MDF', cnc: 'X' })).toEqual([]);
    expect(assemblySteps(config, { codigos: [{ placa: 'MDF', cc: 1, qtd: 1 }, { placa: 'Ferragem', qtd: 50 }] }))
      .toEqual(['embalagem']);
    expect(assemblySteps(config, { codigos: [{ placa: 'MDF', cc: 1, qtd: '1,5' }] })).toEqual(['montagem', 'embalagem']);
  });

  it('altera a pré-visualização e a aplicação por peça e preserva as escolhas manuais nos vazios', () => {
    const changed = structuredClone(config);
    changed.rules.cnc = ['polimento'];
    const article = {
      codigos: [
        { uid: 'antiga', placa: 'Melamina', cc: 1, cnc: 'X', processo: ['embalagem'], gamaManual: true },
        { uid: 'nova', placa: 'Melamina', cc: 1, cnc: 'X', processo: [] },
        { uid: 'vazia-manual', placa: 'Melamina', cc: 1, processo: [], gamaManual: true },
      ],
      processoArtigo: ['corte'], gamaId: 'regra-manual',
    };
    const filled = applyRouting(changed, article, true);
    expect(filled.article.codigos.map(row => [row.uid, row.processo])).toEqual([
      ['antiga', ['embalagem']], ['nova', ['corte', 'polimento']], ['vazia-manual', []],
    ]);
    expect(filled.article.gamaId).toBe('regra-manual');
    expect(filled.article.processoArtigo).toEqual(['corte']);
    expect(applyRouting(changed, article, false).article.codigos[0].processo).toEqual(['corte', 'polimento']);
    expect(article.codigos[1].processo).toEqual([]);
  });

  it('mantém o histórico ao associar CNC e reimportar peças com códigos repetidos', () => {
    const changed = structuredClone(config);
    changed.rules.cnc = ['polimento'];
    const row = { placa: 'Melamina', cc: 1, cnc: '', processo: ['corte'] };
    associateCnc(changed, row);
    expect(row).toMatchObject({ cnc: 'X', processo: ['corte', 'polimento'] });
    const manual = { ...row, processo: ['montagem'], gamaManual: true };
    associateCnc(changed, manual);
    expect(manual.processo).toEqual(['montagem']);
    const result = mergeCutRows<PieceInput & { uid?: string; peca: string }>([
      { peca: 'A-01', uid: 'histórico-1', processo: ['orlagem'], gamaId: 'reutilizavel' },
      { peca: 'A-01', uid: 'histórico-2', processo: [], gamaManual: true },
      { peca: 'B-01', processo: ['orlagem'] },
    ], [
      { peca: 'A-01', processo: ['corte'] }, { peca: 'A-01', processo: ['corte'] }, { peca: 'B-01', processo: [] },
    ], value => String(value), () => {});
    expect(result).toMatchObject([
      { uid: 'histórico-1', processo: ['orlagem'], gamaId: 'reutilizavel' },
      { uid: 'histórico-2', processo: [], gamaManual: true },
      { uid: 'r2', processo: ['orlagem'] },
    ]);
  });
});
