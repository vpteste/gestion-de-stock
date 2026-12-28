import { describe, expect, it } from 'vitest';
import { detectDelimiter, parseCsv, toCsv } from '../../src/lib/csv';

describe('CSV', () => {
  it('détecte le point-virgule, la virgule et la tabulation', () => {
    expect(detectDelimiter('nom;prix;stock\nA;10;2')).toBe(';');
    expect(detectDelimiter('nom,prix,stock\nA,10,2')).toBe(',');
    expect(detectDelimiter('nom\tprix\tstock\nA\t10\t2')).toBe('\t');
    expect(detectDelimiter('nom;prix,avec;virgule\nA;10;2')).toBe(';');
  });

  it('analyse les champs entre guillemets, séparateurs et sauts de ligne', () => {
    const text = '\uFEFFnom;description;prix\r\n"Marteau; grand";"Ligne 1\nLigne 2";"1 500,50"\r\n"Guillemet ""double""";simple;12\r\n';
    expect(parseCsv(text)).toEqual([
      ['nom', 'description', 'prix'],
      ['Marteau; grand', 'Ligne 1\nLigne 2', '1 500,50'],
      ['Guillemet "double"', 'simple', '12'],
    ]);
  });

  it('ignore les lignes vides et accepte un délimiteur explicite', () => {
    expect(parseCsv('a,b\n\n1,2\n', ',')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(parseCsv('a;b\n1;2', ',')).toEqual([['a;b'], ['1;2']]);
  });

  it('sérialise avec BOM, échappement et protection contre l’injection de formules', () => {
    const csv = toCsv(
      [
        ['nom', 'note', 'prix'],
        ['Marteau; grand', 'Ligne 1\nLigne 2', 1500],
        ['=SUM(A1:A2)', '+1', -5],
        ['Guillemet "double"', '@cmd', 0],
      ],
      ';',
    );
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const rows = parseCsv(csv);
    expect(rows[1]).toEqual(['Marteau; grand', 'Ligne 1\nLigne 2', '1500']);
    expect(rows[2]).toEqual(["'=SUM(A1:A2)", "'+1", '-5']);
    expect(rows[3]).toEqual(['Guillemet "double"', "'@cmd", '0']);
  });

  it('fait un aller-retour fidèle sur des données variées', () => {
    const rows = [
      ['sku', 'nom', 'prix'],
      ['A-1', 'Câble 2,5 mm²', '450'],
      ['A-2', 'Texte "spécial"', '12,50'],
    ];
    expect(parseCsv(toCsv(rows, ';'))).toEqual([
      ['sku', 'nom', 'prix'],
      ['A-1', 'Câble 2,5 mm²', '450'],
      ['A-2', 'Texte "spécial"', '12,50'],
    ]);
  });
});
