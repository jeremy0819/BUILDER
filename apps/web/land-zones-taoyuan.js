/* 桃園區一帶細部計畫範圍：[計畫代號, "", [範圍…]]，編碼同 land-zones-taipei.js；代號對應 land-zoning.js 的計畫。
   桃園市沒有開放範圍圖檔，這裡依公告計畫書裡的示意圖描繪，以公開道路圖對位，相鄰兩份圖的共同邊界相差中位數 5–17 公尺。
   所以離範圍線 30 公尺內會同時列出兩份計畫，正式認定以市府核發的分區證明為準。做法見 docs/architecture/ADR_LIVE_LAND_MAP.md。 */
(function (r) {
  (r.LAND_ZONES = r.LAND_ZONES || {})[68000] = {"date":"2026-12-26","near":30,"zones":[
["nankan","",["qtecVe_vwC_A_AwOcMm]oYyLcJeJaIM_@Dk@lAkAXu@IUgAOcBzA]Ls@?kAYk@c@M_@Do@`@g@GWYCe@LcADuA_@oFcDqDmCcIqEkDyAcDsBkC_DQqAPoDjCcJKY_A[WDo@dBmAhBOd@gAz@qD^yD@qBIoE}AiBaAyRaI{@QeFuB_GkBoEgBgDy@MJy@bDDf@vFjGzBpAn@z@GxB\\bA@n@y@nDe@|@iC~BSd@QvBc@dAiBvAs@JgAEe@Mq@AkEi@kGkBi@E]JMfAElCa@vEdDhIpBlH`@d@dATd@p@CvBl@fE?~DKb@}@fAcBtAsAfBoBtAy@~@oBnEe@ZgCd@}FpB}EbHiBvFcFxSaCxFwC~L{AzCoClEc@`@cAfBsBtB[~Bg@^aALs@~@I^b@|@KdAs@rAkF|GCXLL`APfBdAn@Ct@N~@v@Vx@Bv@hBfBPr@tC~Az@hFp@nA|@d@|En@bCj@zBs@~A{@fFyD|@_AtBcC|E}K`AgAfAe@hAQdAAhFj@xA?v@Q~AgAdAgA`AkCVkA?}@Xs@xDoDv@O`@DzCn@~FdBlClAzCdDrDhDdDdFpCnB|F|C~@x@r@zBh@v@jM~GlAXjBsB|@WnCsDfCeCzf@iSbDc@`A?`LcAvBGtC[f@@pFq@B[kBcDa@wAEuAPqAEeDZuAfAyAjEmBx@AbBz@|@F|Bw@rA{@h@cAj@oBn@eAj@c@t@gA|AuEDaBa@mCDcAx@aD~@uAj@a@bEeBjA_A,cnjcVenuwCnNzDeOf`@eN{E,_mlcVq}vwC|Fr@qBnL}F}@,kzicV{|wwCnNrAeBzJyDdGiGrByI^wH}@x@eLTcM,{zjcVezwwCnIHa@vOoVeEJ_@lIfA"]],
["arts","",["s~icVihuwCoN{D{Nf_@dNzE"]],
["jingguo","",["kzicV{|wwC{R}@UbMy@dLvH|@xI_@hGsBxDeGdB{J","{zjcVezwwCgBbKmIgAK^nVdE`@wO"]],
["nankan-housing","",["aelcV}{vwC}Fs@qBdL|F|@"]],
["taoyuan","",["imicVwspwCSi@e@[gAOkHWeCBq@QaBEOOGgDNaB?uC[}MnAu@PaAg@_A_CmACcAtHuJPg@K{@YW_MwGi@w@m@oBW[iCcBaDcBqCoBeDeFeCwB_DkDmBqAiImC{Co@a@EYFVnAc@@SRKf@JrCEZg@X_@|B?~@X\\J~@BtCNFDd@Ov@c@HGzCQHCx@?~@LH@PMRe@PEj@SHK`@i@DIb@SN?l@Uf@AbG[n@_@`CWd@Ad@]x@]T_@bA?lAmA@QMu@EGQyBMO_@yCIoCa@OQkACyGkAgBEIK[EcCL{@oAi@A?m@QSq@ECs@z@KNWr@E~Am@|@Kv@c@@UfA_A@U`@O@Uf@c@Da@XMJk@VGh@y@@S|@_APEH[TETyAXM@e@VKDmAXc@?m@d@UT]n@ETSx@?HM~@?TL~@DfDEhBa@ZWhAEV[@[t@q@TEXo@n@Sl@iFNIEuDNi@wBnBYr@?|@WjAaAjCeAfA_BfAw@PyA?iFk@eA@iAPgAd@aAfA}E|KuBbC}@~@gFxD_Bz@{Br@cCk@oFs@eAu@W{@}@kFsC}AQs@iBgBCw@Wy@_Aw@u@Oo@BgBeAaAQi@qAsAiAoBOcEToAl@eCpBQbA^nAJlLcAdD?V_H~CyHlBp@~JfFbOnHvL~F?lF`@n@h@`@JdCBn@f@dAd@@`A{AbCPdAlA~@tDlADnAi@rAP`Af@d@xGjDGhAsBXo@`@Qd@Ax@Sx@PbAt@v@h@VhAlCC|CiAfBc@lAsAfCqBdC[t@aAf@WlAiCzDmAvAsCvEsA@uFqCs@G_AL_LpOWjAPj@\\X|ClAvACz@WjA?j@LVjACdAu@`AgAb@g@d@{AjBSh@Fn@d@j@`GjCFfARh@|EjCT^|@n@nCZ|ElBDjAShAMxCRh@pAbAx@LfAOtBHjDEt@H~@Kj@g@LuAXc@~AuAdBeAtADFpAp@~Af@Zv@JdBQ|@cAlHy@vA?t@z@xAHjAm@vAEr@SdCaBjA?jAl@pAErD}Ah@{@I{E_@mB@_AdDu@n@m@vAFhDrGTdAf@b@d@LrAKbAoAtB[v@s@bA@tBfAjADbCaAxHkAj@aAG}DuAaCcCsFKcBNMlAEdCa@|JqBtQeEf@[Pg@?_@}@qBmE{QAwAlHwWl@o@lASn@eAjEqCl@y@DwB_@_C,ehocVkfrwCMNe@wAl@R,u}jcVubmwCAZk@TG^a@TqCZM~@aHt@Y?MMDe@h@_AFkDSaARYzD{A|AE`@WpBMfCpF,crlcVc~mwCyDGOLWAS_@EmCKQ^GHUt@SzA@z@tBXtA,odncVozpwCw@J_@YcA?yBo@kBWKQm@?iAW[Y@]dB{AjIhBPJvAR`@N,i~jcVc`qwCESN}@xA?FHCdA,okocV}kqwCXh@x@r@BZ_@LeBEAu@TiA"]],
["sanmin","",["o_lcV_}swCWqAk@AOL?Xc@^Ol@DtDOHm@hFo@RYn@UDu@p@AZWZiAD[ViB`@gDD_AEUM_A?ILy@?URo@DU\\e@T?l@Yb@ElAWJAd@YLUxAUDIZQD}@~@ARi@x@WFKj@YLE`@g@b@ATa@NATgA~@ATw@b@}@J_Bl@s@DOV{@JBr@p@DPR?l@h@@z@nAbCMZDHJfBDxGjAjABNPnC`@xCHN^xBLFPt@DPLlAA?mA^cA\\U\\y@@e@Ve@^aCZo@@cGTg@?m@ROHc@h@EJa@RIDk@d@QLSAQMI?_ABy@PIF{Cb@INw@Ee@OGCuCK_AY]?_A^}Bf@YD[KsCJg@RS"]],
["zhonglu","",["w`gcV}uswCoc@hDyE|Ae[pMuFbDwEvGgCxC~@fAkGpPnCXc@fA_Av@aDy@Y^\\~CPjMGpHnTx@B{Hhl@F_@sLjAmMlDkMxAqLp@eJlHwC|G}BxBqD"]],
["industry6","",["i|jcVmcmwCgCqFqBLa@V}AD{DzASXR`AGjDi@~@Ed@LLX?`Hu@L_ApC[`@UF_@j@U@["]],
["office2","",["odncVozpwC\\yBa@OwASQKkIiBeBzAA\\ZXhAVl@?JPjBVxBn@bA?^X"]],
["industry7","",["crlcVc~mwCH_@YuA{@uB{AAu@RIT_@FJPDlCR^V@NM"]],
["school-west","",["{hocV_iqwCy@s@Yi@Y@UhA@t@dBD^M"]],
["market5","",["a{jcVe`qwCBeAGIyA?O|@DR"]]
]};
  if (typeof module !== "undefined" && module.exports) module.exports = r.LAND_ZONES[68000];
})(typeof self !== "undefined" ? self : this);
