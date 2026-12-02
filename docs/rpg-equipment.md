# RPG装備・アイテム

武器・防具・アクセサリーを各1つ装備できます。gear.data は slot（weapon / armor / accessory）、rarity、能力補正 stats、任意の skill、asset、character、source を持ちます。基礎能力値は保持し、条件を満たした装備だけを戦力へ加算します。人物専用装備は、その人物の job.data.gear で使えます。

アイテムと称号は所持一覧で確認します。重複は duplicate の ignore、stack、convert で制御し、変換額には convertPT を使います。アバター用衣装は別の選択です。RPGの装備変更でホームの衣装を変更しません。強化、合成、耐久度はありません。
