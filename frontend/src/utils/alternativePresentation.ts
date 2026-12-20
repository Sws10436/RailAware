import type { AlternativeOption } from '../types';

type AlternativePresentationInput = Pick<
  AlternativeOption,
  'alternativeType' |
  'feasibilityStatus' |
  'provider' |
  'isMockData'
>;

export function formatAlternativeStatus(
  alternative: AlternativePresentationInput,
): string {
  switch (alternative.feasibilityStatus) {
    case 'NOT_FEASIBLE':
      return 'Not feasible';

    case 'TIGHT':
      return alternative.isMockData
        ? 'Simulated - tight'
        : 'Tight connection';

    case 'FEASIBLE':
      return alternative.isMockData
        ? 'Simulated - feasible estimate'
        : 'Feasible';

    case 'UNVERIFIED': {
      if (alternative.isMockData === true) {
        return 'Simulated alternative';
      }

      const provider = String(alternative.provider ?? '')
        .trim()
        .toUpperCase()
        .replace(/[\s-]+/g, '_');

      if (
        alternative.alternativeType === 'ALTERNATIVE_TRAIN' &&
        provider === 'HISTORICAL_TIMETABLE'
      ) {
        return 'Timetable-based';
      }

      return 'Unverified';
    }

    default:
      return 'Unverified';
  }
}

export function alternativeVerificationNotice(
  alternative: AlternativePresentationInput,
): string | undefined {
  if (alternative.isMockData === true) {
    return (
      'Simulated recommendation. Actual service, timing ' +
      'and feasibility are not confirmed.'
    );
  }

  if (alternative.feasibilityStatus === 'UNVERIFIED') {
    if (alternative.alternativeType === 'ALTERNATIVE_TRAIN') {
      return (
        'Live running status and seat availability are not ' +
        'confirmed. Verify with official railway services ' +
        'before booking or travelling.'
      );
    }

    return (
      'Actual service availability and feasibility ' +
      'have not been verified.'
    );
  }

  return undefined;
}
