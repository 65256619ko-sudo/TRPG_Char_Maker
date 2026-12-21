# src の目次（python3 build.py --index で作り直し）

## CSS

- `css/01-base-layout.css`（609行）: 
- `css/02-hint-sections-skills.css`（485行）: 
- `css/03-home-groups.css`（519行）: 
- `css/04-v65-damage-memo.css`（521行）: 【v75 見た目の整理】
- `css/05-editor-compact.css`（486行）: 
- `css/06-batch-summary.css`（503行）: 【v83：閲覧モード】 【v87：編集画面「その他」メニューを見やすく】
- `css/07-cards-images.css`（476行）: 【v90：右利きの親指に合わせ、よく使うボタンを右】 【v90：削除ボタンは左端へ（右端は親指でスクロー】 【v91：その他のダイス用の🎲ボタン（割り振り方式】 【v92：成長記録】 【アイコン（SVG）】 【閲覧モード：タップで内訳】
- `css/08-error-jump.css`（547行）: 【エラーから該当行へ飛ぶ】 【技能の分類・成功時の処理】 【基本能力値の表（初期値／増加分／その他／合計）】 【JSON出力：ステータスにする技能の選択】 【自由コマンド・ラベル整理】
- `css/09-compact-ui.css`（512行）: 【画面のコンパクト化：余白・文字・ボタンを詰めて、】 【編集画面のタブと、右下のクイックメニュー】 【パソコン用：右クリックで出る円形（放射状）メニュ】
- `css/10-colors-images.css`（511行）: 【色の差をはっきりさせる・画像を大きく】 【チェック項目は、押せるボタン（ON＝緑、OFF＝】 【ヒントは「？ヒント」ボタンで開く】 【全体を、はっきりした色に。タブごとに色分け】 【密度：余白を詰める】 【やりたいこと一覧・案内】
- `css/11-radial-menu.css`（260行）: 
- `css/12-card-output.css`（150行）: 【ホームのカードの「⋯」メニューと、かんたん出力ダ】
- `css/13-viewer-modes.css`（131行）: 【閲覧モード：シンプル／くわしく、確認印、戦闘欄、】
- `css/14-multi-damage.css`（61行）: 【1つの技能にダメージ式を複数つける】
- `css/15-share-hub.css`（41行）: 【共有・出力／反映・読み込み の入口ダイアログ】
- `css/16-abilities.css`（32行）: 【自作の術・能力】
- `css/17-play.css`（1596行）: 【プレイ画面：上＝名前・HP MP SAN・最新の】 【すっきり版：最新の結果は固定せず、ログの一番下に】 【使いやすさの見直し（12 15 夜）】 【B案（12 16）：上＝名前・HP MP SAN】 【マクロ（12 17）】 【マクロのブロック編集（カード＋下から出る編集シー】

## JS

- `js/01-icons-roll-basics.js`（461行）: 【アイコン（24x24の線画。色は文字色に従う）】 icon setIconText fillIcons rollCommandPrefix updateRollModeButton textLines mapLines
- `js/02-palette-reorder.js`（510行）: reorderGroup markSelectionBar moveOneLine renderOrderList jsonizePalette generatedPaletteText regeneratePaletteOutput manualPaletteCommands
- `js/03-editor-tabs.js`（527行）: 【編集画面のタブ（基本／能力値／技能／出力）と、右】 editorTabsOn tabOfSection editorSections activeTab updateEditorTabCounts updateTabsH applyEditorTabs
- `js/04-radial-menu-labels.js`（437行）: ctxScreenOk ctxAllowed ctxTab 【スマホ：空いている所を0.5秒長押しすると、同じ】 renderQuickPanel 【ラベル（分類）の名前変更・削除】 catUsage openCatManager
- `js/05-free-commands-stats.js`（421行）: commitPaletteOrder knownRefNames freeCommandLine freeCommandWarnings updateFreeCommandPreview statDelta statTotal statDeltaInput
- `js/06-skill-status-cats.js`（439行）: 【JSON出力：技能の成功値をステータスにするか】 skillStatusExcluded setSkillStatusMode renderSkillStatusPanel skillBaseName defaultSkillCats effectiveSkillCats rowCatsExplicit
- `js/07-skill-rows-presets.js`（459行）: recalcSkillRow updatePointSummary setSkillPointMode addDamage 【基本技能（定番技能・戦闘機能）のカタログ】 【技能欄の並べ替えとチャパレの並べ替えを連動させる】 skillLineOwners paletteSkillSeq
- `js/08-skill-autocomplete-lists.js`（511行）: 【技能名・判定名の予測入力：基本技能カタログから候】 findRowByName removeBlankSkillRows dodgeSkillRow applyDodgeSkill applyDodge applyPresetItem applyPresetItems
- `js/09-profile-lists-memo.js`（439行）: readProfile writeProfile 【v67：装備品・呪文・魔導書の追加リスト（メモに】 addListRow readLists writeLists secretMemoBlock listMemoBlocks
- `js/10-derived-status-db.js`（465行）: updateDerivedPreviews calculateDB dbLabelParts replaceDBWithLabels restoreDBLabels currentDBNeg pushDBStatuses literalizeNames
- `js/11-make-data-json.js`（441行）: makeData prepareGeneratedName collectSkillReferenceIssues closeSkillFix openSkillFixDialog applySkillFix offerSkillFix generateJSON
- `js/12-import-palette-autoupdate.js`（431行）: importCharacterJSON generatePaletteAfterFix 【自動更新（ライブプレビュー）：フォームを編集する】 setAutoStatus updateAutoButton formHasDice runAutoUpdate scheduleAutoUpdate
- `js/13-storage-lz.js`（443行）: 【キャラクター保存・ホーム・グループ管理】 characterGroupIds uid 【保存の圧縮（LZW：バイト列→1文字1コード、辞】 lzEncode lzDecode packStore unpackStore
- `js/14-home-groups-filter.js`（463行）: askDialog 【ホームの整理：グループ絞り込み・並び順・まとめて】 sortCharacters setCharacterGroups renderFilterChips visibleHomeCharacters batchGroupItems updateBulkBar
- `js/15-home-cards-batch.js`（465行）: copyCharacterJSON makeHomeTutorial homeStatsOn makeHomeStats makeCharacterCard setBatchImage renderBatchImage makeBatchRow
- `js/16-group-select-batch.js`（447行）: refreshCharacterGroupSelect createGroupFromCharacterSelect confirmCreateCharacterGroup refreshBatchSelect batchMsg closeBatchDialog substDiceNames liveStatCtx
- `js/17-images-share.js`（498行）: setImgUrl uploadOneImage ensureImagesUploaded configureImageUpload 【v99：共有リンク。キャラクターを圧縮して、リン】 b64urlEncode b64urlDecode streamBytes
- `js/18-growth-record.js`（737行）: rollDetailed 【v92：成長記録（通ったシナリオ・技能の成長・獲】
- `js/19-error-jump-backup-hints.js`（485行）: 【エラー文の「技能「鍵開け」の…」から、該当する入】 findErrorTarget jumpToErrorTarget collectBackupSettings restoreBackupSettings detectHomeFile restoreBackupObject importAsNewCharacter
- `js/20-guide-radial-settings.js`（477行）: closeGuideBar runGuide 【円形メニューの設定】 rsPersist rsSlotOf rsRender rsAssign openRadialSettings
- `js/21-notifications-secret-memo.js`（432行）: applySkillSet 【v69：ロックメモ（パスワードで暗号化：PBKD】 secretDerive secretEncryptNow secretQueue askPassword restoreSecret renderSecret
- `js/22-portraits.js`（475行）: portraitStep portraitFull scheduleImageGc formImageIds allSavedImageIds gcImages collectBackupImages restoreBackupImages
- `js/23-viewer.js`（601行）: viewerCompute vwSec vwTile vwSubst vwGrowthRows vwDetailBody vwTapTiles vwSkillDetail
- `js/24-viewer-nav-presets.js`（543行）: viewerBarMode showViewer showViewerFromEditor returnToEditorFromViewer 【v85：他ツールから来たキャラの標準ダメージ／い】 presetDamageFor applyDefaultDamage iaLooksLike
- `js/25-card-output.js`（501行）: 【ホームのカードの「⋯」メニューと、ホームから使え】 cardRecord removeCharacterFromGroup cardActionList cardRadialActions closeCardMenu openCardMenu cardLoadBackground
- `js/26-viewer-modes.js`（421行）: 【閲覧モードの改善：シンプル／くわしく、確認印、戦】 vwGetMode vwSetMode vwIsOriginal vwSkillTouched vwLim vwModeBar vwChecks
- `js/27-multi-damage.js`（104行）: 【1つの技能に、ダメージ式を複数つける】 rowDamageExtras rowDamageMoreData rowDamageList rowHasDamage rowDamageTexts addDamageExtra setRowDamageMore
- `js/28-share-hub.js`（303行）: 【「共有・出力」と「反映・読み込み」：ばらばらだっ】 crc32 pngChunks pngEmbed pngExtractShare isImageFile openCharacterFromImage vwShareCode
- `js/29-pixel-code.js`（356行）: 【画像に「キャラ情報コード」のページを足す（LIN】 gfMul gfDiv gfInv polyScale polyAdd polyMul polyEval
- `js/30-history-back.js`（79行）: 【戻る操作（スマホの戻るボタン・ブラウザの戻る）へ】
- `js/31-edit-undo.js`（178行）: 【編集の取り消し・やり直し（変更ごとの状態を、でき】
- `js/32-abilities.js`（498行）: 【自作の術・能力：ルールを先に決めておき、n を入】
- `js/33-dice-engine.js`（693行）: 
- `js/34-play.js`（2177行）: 【プレイ画面（ホームのカード／閲覧画面から入る）】 plGet plPut plSet plSetSave plEl plBtn plId
- `js/35-play-macro.js`（971行）: 【プレイ画面：マクロ（手順を文章で書いて、ボタンや】 plMacros plMacrosSave plMacroKey plMacroErr plMacroParse plMacroRhs0 plMacroTokens
- `js/36-play-blocks.js`（1516行）: 【プレイ画面：マクロのブロック編集】 plCondParse plCondText plCondKind plCondSay plBlkClassify plBlkCallSplit plBlkCompose
- `js/37-play-clang.js`（594行）: 【マクロのコードは、C言語ふうの書き方が基本】 plIsC plCScan plCSplit plCUnq plCEsc plCStats plCx
- `js/38-play-spec.js`（369行）: plBlkSpecKey plBlkSpecView
