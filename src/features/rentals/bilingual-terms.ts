export interface BilingualClause {
  readonly number: number
  readonly en: string
  readonly ar: string
}

/**
 * Default 16 bilingual English & Arabic car rental Terms & Conditions clauses.
 * Agencies can customise them in Settings -> Contract wording; if customised, the
 * agreement parser pairs numbered English & Arabic lines side by side.
 */
export const DEFAULT_BILINGUAL_CLAUSES: readonly BilingualClause[] = [
  {
    number: 1,
    en: 'The age of the renter must be over 18 years and should possess a valid driving licence.',
    ar: '١. يجب أن يكون عمر المستأجر أكثر من ١٨ عاماً ويجب أن يحمل رخصة قيادة صالحة.',
  },
  {
    number: 2,
    en: 'The renter is not allowed to take the car outside the country without a NOC from the firm. In case of violation, he/she shall be fined 100 rials.',
    ar: '٢. لا يسمح للمستأجر بأخذ السيارة خارج البلد دون تصريح من الشركة، في حالة التجاوز سيتم فرض غرامة قدرها ١٠٠ ريال عماني.',
  },
  {
    number: 3,
    en: 'The client is required to return the car at the specified time as per the rental contract. A late fee of 2 per hour will be charged for every hour of delay.',
    ar: '٣. يُطلب من العميل أن يعيد السيارة في الوقت المحدد وفقاً لعقد الإيجار، سيتم تحصيل رسوم تأخير قدرها ٢ ريال عماني لكل ساعة تأخير.',
  },
  {
    number: 4,
    en: 'Fuel level should be same as received while returning the car. The renter should pay as per the norm for the difference in fuel level.',
    ar: '٤. يجب أن يكون مستوى الوقود نفسه كما تم استلامه عند إعادة السيارة، يجب على المستأجر أن يدفع وفقاً للمعايير المتفق عليها بفرق مستوى الوقود.',
  },
  {
    number: 5,
    en: 'The renter should inform the office in case of technical problems or breakage. The client is not allowed to repair it without consent from the office.',
    ar: '٥. يجب على المستأجر إبلاغ الشركة في حالة وجود مشاكل فنية أو تلف، غير مسموح للعميل بإصلاح السيارة دون موافقة من الشركة.',
  },
  {
    number: 6,
    en: 'If there is an accident, theft, or damage to the vehicle while on the road or parked, the renter must report it to the nearest police station and obtain a police report. The renter is responsible for all legal procedures and liable for paying repair charges or insurance excess, as well as the rental fees until the vehicle is repaired and ready for rent.',
    ar: '٦. إذا حدث حادث أو سرقة أو تعرضت السيارة لأضرار أثناء القيادة أو وقوفها، يجب على المستأجر إبلاغ أقرب مركز للشرطة والحصول على تقرير شرطة، المستأجر مسؤول عن جميع الإجراءات القانونية وملزم بدفع تكاليف الإصلاح أو الزيادة في التأمين، بالإضافة إلى رسوم الإيجار حتى يتم إصلاح السيارة وتكون جاهزة للإيجار.',
  },
  {
    number: 7,
    en: 'The renter is liable for any traffic offenses, violations of local laws, or illegal use of the vehicle during the rental period. If any charges occur after the rental period, as notified by the traffic department or other authorities, the renter must pay them upon request, along with an additional admin/services charge per occurrence.',
    ar: '٧. المستأجر مسؤول عن أي مخالفات مرور أو انتهاكات للقوانين المحلية أو استخدام غير قانوني للمركبة خلال فترة الإيجار. إذا كانت هناك أي رسوم تنشأ بعد انتهاء فترة الإيجار حسب إخطار من إدارة المرور أو السلطات الأخرى، يجب على المستأجر أن يدفعها بناءً على الطلب جنباً إلى جنب مع رسوم إدارية / خدمات إضافية لكل حدث.',
  },
  {
    number: 8,
    en: 'The renter must only use the vehicle for regular purposes and cannot use it for rally, racing, towing, testing/driving in competitions, subletting, or transporting hazardous materials or animals (dead or alive). They should also avoid any materials that may spoil the vehicle, including upholstery and seats, or create a foul smell. If there is damage to the upholstery or a foul smell, a fine of 25 rials will be charged.',
    ar: '٨. يجب أن يستخدم المستأجر المركبة فقط للأغراض العادية ولا يجوز استخدامها للرالي أو السباق أو الجر أو الاختبار أو المشاركة في المسابقات أو التأجير الفرعي أو نقل المواد الخطرة أو الحيوانات (الميتة أو الحية). يجب على المستأجر أيضاً تجنب استخدام أي مواد قد تلوث المركبة بما في ذلك التنجيد والمقاعد أو تسبب رائحة كريهة. إذا كان هناك أضرار في التنجيد أو رائحة كريهة سيتم تحصيل غرامة قدرها ٢٥ ريال عماني.',
  },
  {
    number: 9,
    en: 'Ensure that the vehicle is returned in a clean condition both inside and outside. Failure to do so will result in a car wash fee of 10.',
    ar: '٩. تأكد من أن المركبة تعود في حالة نظيفة من الداخل والخارج، في حال عدم الامتثال لذلك سيتم تحصيل رسم غسيل السيارة قدره ١٠ ريال عماني.',
  },
  {
    number: 10,
    en: 'Smoking is not allowed inside the car. A fine of 40 rials will be charged for violation of same.',
    ar: '١٠. التدخين غير مسموح داخل السيارة، سيتم فرض غرامة قدرها ٤٠ ريال عماني في حالة انتهاك هذا القرار.',
  },
  {
    number: 11,
    en: 'A fine of 250 rials will be charged if any tampering/adjustment found on odometer.',
    ar: '١١. سيتم فرض غرامة قدرها ٢٥٠ ريال عماني إذا تم اكتشاف أي تلاعب / تعديل على عداد السرعة.',
  },
  {
    number: 12,
    en: 'It is against the law to drive the vehicle under the influence of alcohol & drugs and therefore, the responsibility for any damages caused to the vehicle in an accident falls upon the renter. The renter will be liable to pay for the damages, including the rental charges until the day the vehicle is repaired and ready for rent.',
    ar: '١٢. ممنوع قيادة المركبة تحت تأثير الكحول والمخدرات، وبالتالي يتحمل المستأجر المسؤولية عن أي أضرار تسببت في المركبة نتيجة لحادث، وسيتعين على المستأجر دفع تكاليف الأضرار بما في ذلك رسوم الإيجار حتى يتم إصلاح المركبة وتكون جاهزة للإيجار.',
  },
  {
    number: 13,
    en: 'The renter is permitted to drive up to 200km per day, and any additional distance will incur charges based on the vehicle segment.',
    ar: '١٣. يُسمح للمستأجر بقيادة مسافة تصل إلى ٢٠٠ كيلومتر في اليوم، وأي مسافة إضافية ستتحمل رسوماً بناءً على فئة السيارة.',
  },
  {
    number: 14,
    en: 'The rent for one day covers 24 hours only. Any extra hours will have an additional charge.',
    ar: '١٤. الإيجار ليوم واحد يغطي ٢٤ ساعة فقط، أي ساعات إضافية ستكون هناك رسوم إضافية.',
  },
  {
    number: 15,
    en: 'If no agreement is made for weekly or monthly rental, the rent will be charged on a daily basis.',
    ar: '١٥. إذا لم يتم التوصل إلى اتفاق بشأن الإيجار الأسبوعي أو الشهري سيتم فرض رسوم الإيجار على أساس يومي.',
  },
  {
    number: 16,
    en: "The lessor is not responsible for any loss or damages to the renter or third parties arising from the use of the vehicle. This includes loss or damages to the renter's personal belongings left in the vehicle during or after the rental period. The lessor is also not liable for any inconvenience caused by delivery delays, breakdowns, or any other factors beyond the lessor's control.",
    ar: '١٦. المؤجر غير مسؤول عن أي خسارة أو أضرار تتعلق بالمستأجر أو الأطراف الثالثة ناتجة عن استخدام المركبة، ويشمل ذلك فقدان أو تلف أمتعة المستأجر المتروكة في المركبة أثناء فترة الإيجار أو بعدها، كما أن المؤجر غير مسؤول أيضاً عن أي إزعاج ينجم عن تأخيرات في التسليم أو أعطال أو أي عوامل أخرى خارجة عن سيطرة المؤجر.',
  },
]

export const DEFAULT_ENGLISH_TERMS_TEXT = DEFAULT_BILINGUAL_CLAUSES.map(
  (c) => `${c.number}. ${c.en}`,
).join('\n\n')

export const DEFAULT_ARABIC_TERMS_TEXT = DEFAULT_BILINGUAL_CLAUSES.map((c) => c.ar).join('\n\n')

function splitClauses(raw: string | null | undefined): string[] {
  if (!raw || !raw.trim()) return []
  return raw
    .split(/\n{2,}|(?=\n?\d+[.)]\s)/)
    .map((line) => line.trim())
    .filter(Boolean)
}

/**
 * Combines agency-edited English & Arabic contract terms into ordered clause rows
 * for Page 2 of the bilingual rental agreement, falling back cleanly when empty.
 */
export function resolveBilingualClauses(
  enRaw: string | null | undefined,
  arRaw: string | null | undefined,
): BilingualClause[] {
  const enList = splitClauses(enRaw)
  const arList = splitClauses(arRaw)

  if (enList.length === 0 && arList.length === 0) {
    return [...DEFAULT_BILINGUAL_CLAUSES]
  }

  const count = Math.max(enList.length, arList.length)
  const clauses: BilingualClause[] = []
  for (let i = 0; i < count; i += 1) {
    const enText = enList[i] ?? DEFAULT_BILINGUAL_CLAUSES[i]?.en ?? ''
    const arText = arList[i] ?? DEFAULT_BILINGUAL_CLAUSES[i]?.ar ?? ''
    clauses.push({
      number: i + 1,
      en: enText.replace(/^\d+[.)]\s*/, ''),
      ar: arText,
    })
  }
  return clauses
}
