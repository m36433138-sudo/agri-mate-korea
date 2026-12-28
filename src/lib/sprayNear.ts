/** YR08 · YR06에 단 묘매트살포기(TS08) 조각과 맞닿아 있는 조각들: 묶음_그림 번호 (살포기 책은 P) → 많이 닿은 차례. scripts/models/near.py가 만든다 (손으로 고치지 않는다) */
export const SPRAY_NEAR: Record<string, string> = {
  spbar_P11: "press_152",
  spcover_P14: "spframe_P7 spstay_P12",
  spctrl_P2: "spframe_P9 spframe_P7 sproll_P3 sphopper_P4 sphopper_P5",
  spframe_P19: "rotor_112 rotor_111",
  spframe_P7: "spcover_P14 spctrl_P2 rotor_111 rotor_112 sphopper_P5",
  spframe_P9: "sphopper_P4 sphopper_P5 sproll_P3 spctrl_P2 spstay_P12",
  sphopper_P4: "spframe_P9 sproll_P3 spctrl_P2",
  sphopper_P5: "spframe_P9 sproll_P3 spstay_P12 spctrl_P2 spframe_P7",
  sproll_P3: "sphopper_P4 sphopper_P5 spframe_P9 spctrl_P2",
  spstay_P12: "rotor_111 sphopper_P5 spcover_P14 rotor_112 spframe_P9 table_140",
};
